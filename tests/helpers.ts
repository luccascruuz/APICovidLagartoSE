import { readFile } from 'node:fs/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import { criarApp } from '../src/app'
import { config as configBase, type Config } from '../src/config/env'
import { FileCache } from '../src/ingestion/file-cache'
import { OpenDataSusClient } from '../src/ingestion/opendatasus.client'
import { SyncService } from '../src/ingestion/sync.service'
import { EstadoDados } from '../src/modules/sistema/estado-dados'
import { InMemorySragRepository, type SragRepository } from '../src/modules/srag/srag.repository'
import { SragService } from '../src/modules/srag/srag.service'
import type { Monitoramento } from '../src/observability/monitoramento'
import { logger } from '../src/shared/logger'

export const CSV_URL = 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG/2026/INFLUD26-02-11-2026.csv'

export function criarFetchFalso(arquivoCsv = CSV_URL) {
  return vi.fn(async (entrada: string | URL | Request) => {
    const url = String(entrada)
    if (url.endsWith('.csv')) {
      return new Response(await readFile(path.join(__dirname, 'fixtures', 'srag-amostra.csv')))
    }
    return new Response(`<a href="${arquivoCsv}">CSV</a>`)
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

export interface OpcoesAmbiente {
  config?: Partial<Config>
  fetch?: typeof fetch
  hoje?: Date
  repository?: SragRepository
  monitoramento?: Monitoramento
  inicioProcesso?: Date
  semCacheEmArquivo?: boolean
  semSincronizacao?: boolean
}

export async function criarAmbiente(opcoes: OpcoesAmbiente = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'srag-teste-'))
  const config: Config = { ...configBase, anos: [2026], dataDir, rateLimitPorMinuto: 0, ...opcoes.config }
  const fetchFn = opcoes.fetch ?? criarFetchFalso()
  const repository = opcoes.repository ?? new InMemorySragRepository()
  const cache = opcoes.semCacheEmArquivo ? null : new FileCache(config.dataDir)
  const opendatasus = new OpenDataSusClient(config.datasetUrl, fetchFn, {}, { indiceUrl: config.opendatasusIndiceUrl })
  const sync = new SyncService(
    repository,
    opendatasus,
    cache,
    { anos: config.anos, intervaloHoras: 0, origem: 'teste' },
    logger,
    opcoes.monitoramento,
  )
  const hoje = opcoes.hoje ?? new Date('2026-11-04T12:00:00Z')
  const service = new SragService(repository, () => hoje)
  const estado = new EstadoDados(repository, opcoes.semSincronizacao ? undefined : sync)
  const app = criarApp({
    config,
    logger,
    service,
    estado,
    opendatasus,
    sync: opcoes.semSincronizacao ? undefined : sync,
    monitoramento: opcoes.monitoramento,
    inicioProcesso: opcoes.inicioProcesso,
  })
  return {
    app,
    sync,
    estado,
    repository,
    cache,
    fetchFn,
    config,
    limpar: () => rm(config.dataDir, { recursive: true, force: true }),
  }
}
