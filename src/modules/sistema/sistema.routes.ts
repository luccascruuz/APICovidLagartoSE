import { createHash, timingSafeEqual } from 'node:crypto'
import { Router, type RequestHandler } from 'express'
import type { Config } from '../../config/env'
import type { OpenDataSusClient } from '../../ingestion/opendatasus.client'
import type { SyncService } from '../../ingestion/sync.service'
import type { Metricas } from '../../observability/metricas'
import type { Monitoramento } from '../../observability/monitoramento'
import { avaliarSaude } from '../../observability/saude'
import { renderizarStatus, type StatusApi } from '../../observability/status'
import { AppError, mensagemDoErro } from '../../shared/errors'
import { sincronizarSchema } from '../srag/srag.schemas'
import type { SragService } from '../srag/srag.service'
import { MUNICIPIOS, UF } from '../territorio/sergipe'
import type { EstadoDados } from './estado-dados'

const HISTORICO_NO_STATUS = 10

function tokensIguais(recebido: string, esperado: string): boolean {
  const a = createHash('sha256').update(recebido).digest()
  const b = createHash('sha256').update(esperado).digest()
  return timingSafeEqual(a, b)
}

export interface SistemaDeps {
  config: Config
  estado: EstadoDados
  service: SragService
  metricas: Metricas
  monitoramento: Monitoramento
  inicioProcesso: Date
  opendatasus: OpenDataSusClient
  sync?: SyncService
}

export function regiaoDeExecucao(): string | null {
  return process.env.VERCEL_REGION ?? null
}

export function sistemaRoutes(deps: SistemaDeps): Router {
  const { config, estado, service, metricas, monitoramento, inicioProcesso, sync, opendatasus } = deps
  const router = Router()

  const saude = async () =>
    avaliarSaude({
      dadosCarregados: await estado.pronto(),
      sincronizacao: await estado.sincronizacao(),
      maxHorasSemSync: config.saudeMaxHorasSemSync,
      inicioProcesso,
    })

  const status = async (): Promise<StatusApi> => {
    const [resultadoSaude, dados, sincronizacao, historico] = await Promise.all([
      saude(),
      service.fontes(),
      estado.sincronizacao(),
      estado.historico(HISTORICO_NO_STATUS),
    ])
    return {
      geradoEm: new Date().toISOString(),
      uf: { sigla: UF.sigla, nome: UF.nome },
      armazenamento: config.mongoUri ? 'mongodb' : 'memoria',
      regiao: regiaoDeExecucao(),
      saude: resultadoSaude,
      dados,
      sincronizacao: {
        ...sincronizacao,
        nesteProcesso: estado.sincronizaNesteProcesso,
        intervaloHoras: estado.sincronizaNesteProcesso ? config.syncIntervaloHoras : 0,
      },
      historico,
      integracoes: monitoramento.integracoes,
      metricas: metricas.snapshot(),
    }
  }

  router.get('/health', async (_req, res) => {
    const resultado = await saude()
    res.setHeader('Cache-Control', 'no-store')
    res.status(resultado.status === 'indisponivel' ? 503 : 200).json(resultado)
  })

  router.get('/status.json', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(await status())
  })

  router.get('/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send(renderizarStatus(await status()))
  })

  router.get('/v1/fonte/arquivos', async (_req, res) => {
    let arquivos
    try {
      arquivos = await opendatasus.descobrirArquivos()
    } catch (erro) {
      throw new AppError(502, 'OPENDATASUS_INDISPONIVEL', `Não foi possível ler a página do OpenDataSUS: ${mensagemDoErro(erro)}`)
    }
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800')
    res.json({
      dados: {
        pagina: config.datasetUrl,
        consultadoEm: new Date().toISOString(),
        regiao: regiaoDeExecucao(),
        arquivos: [...arquivos.values()].sort((a, b) => a.ano - b.ano),
      },
    })
  })

  router.get('/v1/fonte', async (_req, res) => {
    res.json({
      dados: {
        uf: { sigla: UF.sigla, nome: UF.nome, codigoIbge: UF.codigoIbge, municipios: MUNICIPIOS.length },
        origem: {
          sistema: 'SIVEP-Gripe — Ministério da Saúde',
          conjuntoDeDados: config.datasetUrl,
          descricao:
            'Casos de Síndrome Respiratória Aguda Grave (SRAG) hospitalizados e óbitos por SRAG de residentes em Sergipe, pelo município de residência do paciente.',
        },
        anos: await service.fontes(),
        sincronizacao: await estado.sincronizacao(),
      },
    })
  })

  const exigirToken: RequestHandler = (req, _res, next) => {
    if (!config.adminToken || !sync) {
      return next(new AppError(404, 'ROTA_NAO_ENCONTRADA', 'Rota administrativa desativada'))
    }
    const [tipo, token] = (req.headers.authorization ?? '').split(' ')
    if (tipo !== 'Bearer' || !token || !tokensIguais(token, config.adminToken)) {
      return next(new AppError(401, 'NAO_AUTORIZADO', 'Token de administrador inválido ou ausente'))
    }
    next()
  }

  router.post('/v1/admin/sincronizar', exigirToken, (req, res) => {
    const { forcar } = sincronizarSchema.parse(req.body ?? {})
    const servico = sync!
    const jaEmAndamento = servico.emAndamento
    void servico.sincronizar({ forcar }).catch(() => undefined)
    res.status(202).json({
      mensagem: jaEmAndamento ? 'Já existe uma sincronização em andamento' : 'Sincronização iniciada',
      status: servico.status,
    })
  })

  return router
}
