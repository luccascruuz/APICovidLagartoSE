import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE_ARQUIVOS_SRAG, OpenDataSusClient, datasEntre, nomeDoArquivo } from '../src/ingestion/opendatasus.client'
import { ESCOPO_IMPORTACAO, VERSAO_IMPORTACAO } from '../src/modules/srag/srag.mapper'
import { criarAmbiente } from './helpers'
import { fonte, gerarCasos } from './mongo-helpers'

const url = (ano: number, data: string) => `${BASE_ARQUIVOS_SRAG}/${ano}/${nomeDoArquivo(ano, data)}`

function armazenamento(existentes: string[], opcoes: { paginaFora?: boolean } = {}) {
  const consultas: string[] = []
  const fetchFn = vi.fn(async (entrada: string | URL | Request, init?: RequestInit) => {
    const endereco = String(entrada)
    if (!endereco.endsWith('.csv')) {
      if (opcoes.paginaFora !== false) throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 189.28.130.6:443') })
      return new Response(existentes.map((e) => `<a href="${e}">CSV</a>`).join(''))
    }
    if (init?.method === 'HEAD') {
      consultas.push(endereco)
      return new Response(null, { status: existentes.includes(endereco) ? 200 : 403 })
    }
    return new Response(await readFile(path.join(__dirname, 'fixtures', 'srag-amostra.csv')))
  }) as unknown as typeof fetch
  return { fetchFn, consultas }
}

describe('nomes dos arquivos', () => {
  it('segue o padrão do Ministério', () => {
    expect(nomeDoArquivo(2026, '2026-11-30')).toBe('INFLUD26-30-11-2026.csv')
    expect(nomeDoArquivo(2019, '2026-03-23')).toBe('INFLUD19-23-03-2026.csv')
  })

  it('lista as datas da mais recente para a mais antiga, inclusive nos extremos', () => {
    expect(datasEntre('2026-11-29', '2026-12-02')).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29'])
    expect(datasEntre('2026-12-03', '2026-12-02')).toEqual([])
  })
})

describe('procurarArquivoMaisRecente', () => {
  it('acha o arquivo mais recente que existe no intervalo', async () => {
    const { fetchFn } = armazenamento([url(2026, '2026-11-23'), url(2026, '2026-11-30')])
    const cliente = new OpenDataSusClient('https://pagina', fetchFn)
    expect(await cliente.procurarArquivoMaisRecente(2026, '2026-11-20', '2026-12-08')).toEqual({
      ano: 2026,
      arquivo: 'INFLUD26-30-11-2026.csv',
      url: url(2026, '2026-11-30'),
      publicadoEm: '2026-11-30',
    })
  })

  it('devolve null se nada existir no intervalo', async () => {
    const { fetchFn } = armazenamento([url(2026, '2026-11-23')])
    expect(await new OpenDataSusClient('https://p', fetchFn).procurarArquivoMaisRecente(2026, '2026-11-24', '2026-12-08')).toBeNull()
  })

  it('falha se o armazenamento responder algo diferente de existe/não existe', async () => {
    const fetchFn = (async () => new Response(null, { status: 503 })) as typeof fetch
    await expect(new OpenDataSusClient('https://p', fetchFn).procurarArquivoMaisRecente(2026, '2026-12-01', '2026-12-02')).rejects.toThrow(
      /respondeu 503/,
    )
  })
})

describe('sincronização com a página do OpenDataSUS fora do ar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T09:23:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const fonteConhecida = (data: string) => ({
    ...fonte(2026, 2, nomeDoArquivo(2026, data)),
    url: url(2026, data),
    publicadoEm: data,
    escopo: ESCOPO_IMPORTACAO,
    versaoImportacao: VERSAO_IMPORTACAO,
  })

  async function ambiente(existentes: string[], conhecido?: string, ultimoSucesso?: string) {
    const s3 = armazenamento(existentes)
    const amb = await criarAmbiente({ fetch: s3.fetchFn })
    if (conhecido) await amb.repository.salvarAno(fonteConhecida(conhecido), gerarCasos(2026, 2))
    if (ultimoSucesso) {
      await amb.repository.registrarSincronizacao({
        origem: 'github-actions',
        iniciadaEm: ultimoSucesso,
        finalizadaEm: ultimoSucesso,
        sucesso: true,
        anos: [{ ano: 2026, situacao: 'sem_alteracao' }],
      })
    }
    return { amb, ...s3 }
  }

  it('acha e importa o arquivo novo direto no armazenamento do Ministério', async () => {
    const { amb } = await ambiente([url(2026, '2026-11-23'), url(2026, '2026-11-30')], '2026-11-23', '2026-12-04T10:42:00Z')
    try {
      const [resultado] = await amb.sync.sincronizar()
      expect(resultado).toMatchObject({ ano: 2026, situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv', totalCasos: 5 })
      expect((await amb.repository.fontes())[0]).toMatchObject({ publicadoEm: '2026-11-30', url: url(2026, '2026-11-30') })
      expect(amb.sync.status.ultimaExecucao?.sucesso).toBe(true)
    } finally {
      await amb.limpar()
    }
  })

  it('acha arquivo publicado com data anterior à última sincronização bem-sucedida', async () => {
    const { amb } = await ambiente([url(2026, '2026-11-23'), url(2026, '2026-11-30')], '2026-11-23', '2026-12-06T21:23:00Z')
    try {
      expect((await amb.sync.sincronizar())[0]).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv' })
    } finally {
      await amb.limpar()
    }
  })

  it('sem arquivo novo, mantém o ano e consulta só os dias depois do arquivo que já está no banco', async () => {
    const { amb, consultas } = await ambiente([url(2026, '2026-11-30')], '2026-11-30', '2026-12-06T21:23:00Z')
    try {
      const [resultado] = await amb.sync.sincronizar()
      expect(resultado).toMatchObject({ situacao: 'sem_alteracao', arquivo: 'INFLUD26-30-11-2026.csv' })
      expect(consultas).toHaveLength(8)
      expect(consultas).toContain(url(2026, '2026-12-08'))
      expect(consultas).toContain(url(2026, '2026-12-01'))
      expect(consultas).not.toContain(url(2026, '2026-11-30'))
    } finally {
      await amb.limpar()
    }
  })

  it('ano nunca importado é procurado nos últimos 60 dias', async () => {
    const { amb } = await ambiente([url(2026, '2026-10-15')])
    try {
      expect((await amb.sync.sincronizar())[0]).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-15-10-2026.csv' })
    } finally {
      await amb.limpar()
    }
  })

  it('se nada for encontrado, a falha continua mostrando o motivo original', async () => {
    const { amb } = await ambiente([])
    try {
      const [resultado] = await amb.sync.sincronizar()
      expect(resultado).toMatchObject({ situacao: 'erro', mensagem: 'fetch failed (connect ECONNREFUSED 189.28.130.6:443)' })
    } finally {
      await amb.limpar()
    }
  })

  it('falha ao consultar o armazenamento mantém o arquivo que já está no banco, em vez de derrubar a sincronização', async () => {
    const fetchFn = (async (entrada: string | URL | Request, init?: RequestInit) => {
      if (!String(entrada).endsWith('.csv')) throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 189.28.130.6:443') })
      if (init?.method === 'HEAD') return new Response(null, { status: 503 })
      throw new Error('não deveria baixar nada')
    }) as typeof fetch
    const amb = await criarAmbiente({ fetch: fetchFn })
    try {
      await amb.repository.salvarAno(fonteConhecida('2026-11-30'), gerarCasos(2026, 2))
      const [resultado] = await amb.sync.sincronizar()
      expect(resultado).toMatchObject({ ano: 2026, situacao: 'sem_alteracao', arquivo: 'INFLUD26-30-11-2026.csv' })
    } finally {
      await amb.limpar()
    }
  })

  it('com a página no ar, nem consulta o armazenamento', async () => {
    const s3 = armazenamento([url(2026, '2026-11-30')], { paginaFora: false })
    const amb = await criarAmbiente({ fetch: s3.fetchFn })
    try {
      expect((await amb.sync.sincronizar())[0]).toMatchObject({ situacao: 'atualizado', arquivo: 'INFLUD26-30-11-2026.csv' })
      expect(s3.consultas).toEqual([])
    } finally {
      await amb.limpar()
    }
  })
})
