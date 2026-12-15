import { readFileSync } from 'node:fs'
import path from 'node:path'
import { MongoClient } from 'mongodb'
import { config as configPadrao, type Config } from './config/env'
import { FileCache } from './ingestion/file-cache'
import { OpenDataSusClient } from './ingestion/opendatasus.client'
import { SyncService } from './ingestion/sync.service'
import { EstadoDados } from './modules/sistema/estado-dados'
import { MongoSragRepository } from './modules/srag/srag.mongo.repository'
import { InMemorySragRepository, type SragRepository } from './modules/srag/srag.repository'
import { SragService } from './modules/srag/srag.service'
import { Metricas } from './observability/metricas'
import { HealthchecksPinger, criarMonitoramento } from './observability/monitoramento'
import { criarSentryReporter } from './observability/sentry'
import { mensagemDoErro } from './shared/errors'
import { logger } from './shared/logger'

export interface OpcoesContainer {
  origem: string
  comSincronizacao: boolean
  anos?: number[]
  config?: Config
}

function versaoDoPacote(): string {
  try {
    const conteudo = readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')
    return (JSON.parse(conteudo) as { version: string }).version
  } catch {
    return process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'desconhecida'
  }
}

export function criarClienteMongo(uri: string): MongoClient {
  return new MongoClient(uri, {
    appName: 'api-srag-sergipe',
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 10_000,
  })
}

const ERROS_DE_REDE = /ESERVFAIL|ETIMEOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|Server selection timed out/i

export async function conectarComRetentativas(
  cliente: Pick<MongoClient, 'connect'>,
  opcoes: { tentativas?: number; esperar?: (ms: number) => Promise<void>; aoFalhar?: (tentativa: number, erro: unknown) => void } = {},
): Promise<void> {
  const tentativas = opcoes.tentativas ?? 6
  const esperar = opcoes.esperar ?? ((ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms)))
  for (let tentativa = 1; ; tentativa++) {
    try {
      await cliente.connect()
      return
    } catch (erro) {
      const deRede = ERROS_DE_REDE.test(String((erro as Error)?.message ?? erro))
      if (!deRede || tentativa >= tentativas) throw erro
      opcoes.aoFalhar?.(tentativa, erro)
      await esperar(2000 * tentativa)
    }
  }
}

export function criarContainer(opcoes: OpcoesContainer) {
  const config = opcoes.config ?? configPadrao
  const inicioProcesso = new Date()

  const monitoramento = criarMonitoramento({
    logger,
    healthchecks:
      opcoes.comSincronizacao && config.healthchecksUrl
        ? new HealthchecksPinger(config.healthchecksUrl, logger)
        : undefined,
    reporter: config.sentryDsn
      ? criarSentryReporter({ dsn: config.sentryDsn, ambiente: config.nodeEnv, versao: versaoDoPacote() })
      : undefined,
  })

  let cliente: MongoClient | null = null
  let repository: SragRepository
  let cache: FileCache | null = null

  if (config.mongoUri) {
    cliente = criarClienteMongo(config.mongoUri)
    repository = new MongoSragRepository(cliente, cliente.db(config.mongoDb))
  } else {
    repository = new InMemorySragRepository()
    cache = new FileCache(config.dataDir)
  }

  const opendatasus = new OpenDataSusClient(
    config.datasetUrl,
    fetch,
    {
      aoRetomar: ({ url, bytesRecebidos, tentativa, erro }) =>
        logger.warn(
          { arquivo: url.split('/').pop(), mbRecebidos: Math.round(bytesRecebidos / 1e6), tentativa, motivo: mensagemDoErro(erro) },
          'Conexão caiu durante o download; retomando de onde parou',
        ),
    },
    { indiceUrl: config.opendatasusIndiceUrl },
  )

  const sync = opcoes.comSincronizacao
    ? new SyncService(
        repository,
        opendatasus,
        cache,
        {
          anos: opcoes.anos ?? config.anos,
          intervaloHoras: config.syncIntervaloHoras,
          origem: opcoes.origem,
        },
        logger,
        monitoramento,
      )
    : undefined

  return {
    config,
    logger,
    repository,
    sync,
    estado: new EstadoDados(repository, sync),
    opendatasus,
    monitoramento,
    inicioProcesso,
    metricas: new Metricas(inicioProcesso),
    service: new SragService(repository),
    armazenamento: cliente ? ('mongodb' as const) : ('memoria' as const),
    async conectar() {
      if (!cliente) return
      await conectarComRetentativas(cliente, {
        aoFalhar: (tentativa, erro) =>
          logger.warn({ tentativa, motivo: (erro as Error).message }, 'Falha ao conectar no MongoDB; tentando de novo'),
      })
    },
    async encerrar() {
      sync?.parar()
      await monitoramento.encerrar()
      await cliente?.close()
    },
  }
}

export type Container = ReturnType<typeof criarContainer>
