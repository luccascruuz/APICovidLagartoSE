import request from 'supertest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE_ARQUIVOS_SRAG, nomeDoArquivo } from '../src/ingestion/opendatasus.client'
import { criarAmbiente } from './helpers'

const INDICE = 'https://api-no-brasil.exemplo/v1/fonte/arquivos'
const url = (ano: number, data: string) => `${BASE_ARQUIVOS_SRAG}/${ano}/${nomeDoArquivo(ano, data)}`

const limpezas: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(limpezas.splice(0).map((f) => f()))
})

function servidores(opcoes: { pagina: 'ok' | 'recusa' | 'erro500'; indice?: 'ok' | 'fora' | 'malicioso'; arquivo?: string }) {
  const arquivo = opcoes.arquivo ?? url(2026, '2026-11-30')
  const chamadas = { pagina: 0, indice: 0, head: 0, csv: 0 }
  const fetchFn = vi.fn(async (entrada: string | URL | Request, init?: RequestInit) => {
    const endereco = String(entrada)
    if (endereco === INDICE) {
      chamadas.indice++
      if (opcoes.indice === 'fora') throw new TypeError('fetch failed')
      const urls = opcoes.indice === 'malicioso' ? ['https://site-malicioso.exemplo/SRAG/2026/INFLUD26-30-11-2026.csv'] : [arquivo]
      return Response.json({ dados: { arquivos: urls.map((u) => ({ url: u, ano: 2026, arquivo: 'qualquer.csv' })) } })
    }
    if (endereco.endsWith('.csv')) {
      if (init?.method === 'HEAD') {
        chamadas.head++
        return new Response(null, { status: endereco === arquivo ? 200 : 403 })
      }
      chamadas.csv++
      return new Response(await readFile(path.join(__dirname, 'fixtures', 'srag-amostra.csv')))
    }
    chamadas.pagina++
    if (opcoes.pagina === 'recusa') throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 189.28.130.6:443') })
    if (opcoes.pagina === 'erro500') return new Response('erro', { status: 500 })
    return new Response(`<a href="${arquivo}">CSV</a>`)
  }) as unknown as typeof fetch
  return { fetchFn, chamadas }
}

describe('GET /v1/fonte/arquivos', () => {
  it('lê a página oficial e devolve os arquivos mais recentes', async () => {
    const { fetchFn } = servidores({ pagina: 'ok' })
    const amb = await criarAmbiente({ fetch: fetchFn })
    limpezas.push(amb.limpar)
    const res = await request(amb.app).get('/v1/fonte/arquivos')
    expect(res.status).toBe(200)
    expect(res.body.dados.arquivos).toEqual([
      { ano: 2026, arquivo: 'INFLUD26-30-11-2026.csv', url: url(2026, '2026-11-30'), publicadoEm: '2026-11-30' },
    ])
    expect(res.body.dados.pagina).toBe(amb.config.datasetUrl)
    expect(res.headers['cache-control']).toBe('public, max-age=300, s-maxage=1800')
  })

  it('responde 502 sem cache se a página do Ministério falhar', async () => {
    const { fetchFn } = servidores({ pagina: 'recusa' })
    const amb = await criarAmbiente({ fetch: fetchFn })
    limpezas.push(amb.limpar)
    const res = await request(amb.app).get('/v1/fonte/arquivos')
    expect(res.status).toBe(502)
    expect(res.body.erro.codigo).toBe('OPENDATASUS_INDISPONIVEL')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('mostra a região de execução no /status quando roda na Vercel', async () => {
    vi.stubEnv('VERCEL_REGION', 'gru1')
    try {
      const amb = await criarAmbiente({ fetch: servidores({ pagina: 'ok' }).fetchFn })
      limpezas.push(amb.limpar)
      expect((await request(amb.app).get('/status.json')).body.regiao).toBe('gru1')
      expect((await request(amb.app).get('/status')).text).toContain('gru1')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('sincronização: página → índice pela API no Brasil → armazenamento', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T09:23:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function sincronizar(opcoes: Parameters<typeof servidores>[0]) {
    const s = servidores(opcoes)
    const amb = await criarAmbiente({ fetch: s.fetchFn, config: { opendatasusIndiceUrl: INDICE } })
    limpezas.push(amb.limpar)
    const [resultado] = await amb.sync.sincronizar()
    return { resultado, chamadas: s.chamadas }
  }

  it('com a página no ar, usa só a página', async () => {
    const { resultado, chamadas } = await sincronizar({ pagina: 'ok', indice: 'ok' })
    expect(resultado).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv' })
    expect(chamadas).toMatchObject({ pagina: 1, indice: 0, head: 0 })
  })

  it('com a página recusando a conexão, usa o índice da API e não adivinha nomes', async () => {
    const { resultado, chamadas } = await sincronizar({ pagina: 'recusa', indice: 'ok' })
    expect(resultado).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv', totalCasos: 5 })
    expect(chamadas).toMatchObject({ pagina: 1, indice: 1, head: 0, csv: 1 })
  })

  it('também usa o índice quando a página responde erro 500', async () => {
    const { resultado, chamadas } = await sincronizar({ pagina: 'erro500', indice: 'ok' })
    expect(resultado?.situacao).toBe('atualizado')
    expect(chamadas.indice).toBe(1)
  })

  it('ignora links do índice que não sejam do armazenamento oficial do Ministério', async () => {
    const { resultado, chamadas } = await sincronizar({ pagina: 'recusa', indice: 'malicioso' })
    expect(resultado).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv' })
    expect(chamadas.head).toBeGreaterThan(0)
  })

  it('se o índice também falhar, recorre ao armazenamento', async () => {
    const { resultado, chamadas } = await sincronizar({ pagina: 'recusa', indice: 'fora' })
    expect(resultado).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv' })
    expect(chamadas).toMatchObject({ indice: 1 })
    expect(chamadas.head).toBeGreaterThan(0)
  })
})
