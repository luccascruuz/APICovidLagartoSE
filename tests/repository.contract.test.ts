import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Agrupamento } from '../src/modules/srag/srag.estatisticas'
import { MongoSragRepository } from '../src/modules/srag/srag.mongo.repository'
import { InMemorySragRepository, type FiltroCasos, type SragRepository } from '../src/modules/srag/srag.repository'
import { MUNICIPIOS_TESTE, fonte, gerarCasos, iniciarMongo } from './mongo-helpers'

let mongo: Awaited<ReturnType<typeof iniciarMongo>>

beforeAll(async () => {
  mongo = await iniciarMongo()
}, 120_000)

afterAll(async () => {
  await mongo?.parar()
})

const implementacoes: [string, () => SragRepository][] = [
  ['memória', () => new InMemorySragRepository()],
  ['MongoDB', () => new MongoSragRepository(mongo.client, mongo.novoBanco(), { validadeFontesMs: 0 })],
]

const filtros: FiltroCasos[] = [
  {},
  { anos: [2025] },
  { anos: [2024, 2026] },
  { municipios: ['280350'] },
  { municipios: ['280030', '280480'], anos: [2025] },
  { semanaInicio: 10, semanaFim: 30 },
  { dataInicio: '2025-03-01', dataFim: '2025-09-30' },
  { classificacao: ['covid19', 'influenza'] },
  { classificacao: ['em_investigacao'] },
  { evolucao: ['obito'] },
  { sexo: ['feminino'] },
  { faixaEtaria: ['menor_1', '80_mais'] },
  { hospitalizado: 'sim', uti: 'sim' },
  { agente: ['vsr', 'covid19'], municipios: ['280350', '280670'] },
]

const agrupamentos: (Agrupamento | undefined)[] = [undefined, 'ano', 'municipio', 'semana']

async function povoar(repo: SragRepository) {
  await repo.salvarAno(fonte(2024, 40), gerarCasos(2024, 40))
  await repo.salvarAno(fonte(2025, 70), gerarCasos(2025, 70))
  await repo.salvarAno(fonte(2026, 55), gerarCasos(2026, 55))
}

const todos = (repo: SragRepository, filtro: FiltroCasos = {}) =>
  repo.buscar(filtro, { pagina: 1, limite: 10_000, ordem: 'asc' }).then((r) => r.itens)

describe.each(implementacoes)('SragRepository: %s', (_nome, criar) => {
  it('salva e conta por ano', async () => {
    const repo = criar()
    await povoar(repo)
    expect((await repo.fontes()).map((f) => [f.ano, f.totalCasos])).toEqual([
      [2024, 40],
      [2025, 70],
      [2026, 55],
    ])
    expect(await todos(repo)).toHaveLength(165)
  })

  it('substitui o ano inteiro ao salvar de novo', async () => {
    const repo = criar()
    await povoar(repo)
    await repo.salvarAno(fonte(2025, 5, 'INFLUD25-09-11-2026.csv'), gerarCasos(2025, 5, 1000))
    const de2025 = await todos(repo, { anos: [2025] })
    expect(de2025).toHaveLength(5)
    expect(de2025.every((c) => Number(c.id) >= 2025 * 100000 + 1000)).toBe(true)
    expect((await repo.fontes()).find((f) => f.ano === 2025)?.arquivo).toBe('INFLUD25-09-11-2026.csv')
    expect(await todos(repo, { anos: [2024] })).toHaveLength(40)
  })

  it('grava anos grandes em lotes', async () => {
    const repo = criar()
    await repo.salvarAno(fonte(2021, 2500), gerarCasos(2021, 2500))
    expect((await repo.estatisticas({}))[0]?.estatisticas.total).toBe(2500)
  })

  it('remove notificações duplicadas dentro do ano', async () => {
    const repo = criar()
    const casos = gerarCasos(2026, 3)
    await repo.salvarAno(fonte(2026, 4), [...casos, casos[0]!])
    expect(await todos(repo)).toHaveLength(3)
    expect((await repo.fontes())[0]?.totalCasos).toBe(3)
  })

  it('aceita ano sem nenhum caso e devolve estatísticas zeradas', async () => {
    const repo = criar()
    await repo.salvarAno(fonte(2019, 0), [])
    expect(await repo.fontes()).toHaveLength(1)
    const [geral] = await repo.estatisticas({})
    expect(geral?.estatisticas).toMatchObject({ total: 0, primeiroInicioSintomas: null, porEvolucao: { obito: 0 } })
    expect(await repo.estatisticas({}, 'municipio')).toEqual([])
  })

  it('busca por id', async () => {
    const repo = criar()
    await povoar(repo)
    expect((await repo.buscarPorId('202500003'))?.ano).toBe(2025)
    expect(await repo.buscarPorId('999')).toBeNull()
  })

  it('não expõe campos internos do banco', async () => {
    const repo = criar()
    await povoar(repo)
    const { itens } = await repo.buscar({}, { pagina: 1, limite: 1, ordem: 'asc' })
    for (const objeto of [itens[0], await repo.buscarPorId('202400001'), (await repo.fontes())[0]]) {
      expect(objeto).not.toHaveProperty('_id')
    }
  })

  it('registra o histórico de sincronizações', async () => {
    const repo = criar()
    expect(await repo.ultimoSucessoSincronizacao()).toBeNull()
    const execucao = (finalizadaEm: string, sucesso: boolean) => ({
      origem: 'teste',
      iniciadaEm: finalizadaEm,
      finalizadaEm,
      sucesso,
      anos: [{ ano: 2026, situacao: sucesso ? ('sem_alteracao' as const) : ('erro' as const) }],
    })
    await repo.registrarSincronizacao(execucao('2026-11-01T10:00:00.000Z', true))
    await repo.registrarSincronizacao(execucao('2026-11-02T10:00:00.000Z', true))
    await repo.registrarSincronizacao(execucao('2026-11-03T10:00:00.000Z', false))
    const historico = await repo.sincronizacoes(2)
    expect(historico.map((h) => h.finalizadaEm)).toEqual(['2026-11-03T10:00:00.000Z', '2026-11-02T10:00:00.000Z'])
    expect(historico[0]).not.toHaveProperty('_id')
    expect(await repo.ultimoSucessoSincronizacao()).toBe('2026-11-02T10:00:00.000Z')
  })
})

describe('memória e MongoDB respondem igual', () => {
  let memoria: SragRepository
  let banco: SragRepository

  beforeAll(async () => {
    memoria = implementacoes[0]![1]()
    banco = implementacoes[1]![1]()
    await povoar(memoria)
    await povoar(banco)
  })

  const combinacoes = filtros.flatMap((f) => agrupamentos.map((a) => [`${JSON.stringify(f)} por ${a ?? 'nada'}`, f, a] as const))

  it.each(combinacoes)('estatísticas %s', async (_descricao, filtro, agrupamento) => {
    const [esperado, obtido] = await Promise.all([memoria.estatisticas(filtro, agrupamento), banco.estatisticas(filtro, agrupamento)])
    expect(esperado.length).toBeGreaterThan(0)
    expect(obtido).toEqual(esperado)
  })

  it.each(filtros.map((f) => [JSON.stringify(f), f] as const))('o total das estatísticas bate com a listagem %s', async (_d, filtro) => {
    const [estatisticas, lista] = await Promise.all([banco.estatisticas(filtro), todos(banco, filtro)])
    expect(estatisticas[0]?.estatisticas.total).toBe(lista.length)
    expect(lista.length).toBeGreaterThan(0)
  })

  it.each([
    [1, 10, 'asc'],
    [2, 10, 'asc'],
    [1, 25, 'desc'],
    [7, 25, 'desc'],
    [99, 10, 'desc'],
  ] as const)('buscar página %s, limite %s, %s', async (pagina, limite, ordem) => {
    const filtro: FiltroCasos = { classificacao: ['outro_virus', 'nao_especificado', 'em_investigacao'] }
    const [esperado, obtido] = await Promise.all([
      memoria.buscar(filtro, { pagina, limite, ordem }),
      banco.buscar(filtro, { pagina, limite, ordem }),
    ])
    expect(obtido).toEqual(esperado)
  })

  it('agrupa por município só com cidades que têm casos', async () => {
    const grupos = await banco.estatisticas({}, 'municipio')
    expect(grupos.map((g) => g.municipio).sort()).toEqual([...MUNICIPIOS_TESTE].sort())
    expect(grupos.reduce((s, g) => s + g.estatisticas.total, 0)).toBe(165)
  })
})

describe('MongoSragRepository', () => {
  it('guarda a lista de anos por um tempo e relê depois da validade', async () => {
    const db = mongo.novoBanco()
    let agora = 0
    const leitura = new MongoSragRepository(mongo.client, db, { validadeFontesMs: 30_000, agora: () => agora })
    const escritor = new MongoSragRepository(mongo.client, db)

    await escritor.salvarAno(fonte(2026, 3), gerarCasos(2026, 3))
    expect(await leitura.fontes()).toHaveLength(1)

    await escritor.salvarAno(fonte(2025, 2), gerarCasos(2025, 2))
    agora = 10_000
    expect(await leitura.fontes()).toHaveLength(1)
    agora = 31_000
    expect(await leitura.fontes()).toHaveLength(2)
  })

  it('a própria gravação invalida a lista de anos na hora', async () => {
    const repo = new MongoSragRepository(mongo.client, mongo.novoBanco(), { validadeFontesMs: 60_000, agora: () => 0 })
    await repo.salvarAno(fonte(2026, 3), gerarCasos(2026, 3))
    expect(await repo.fontes()).toHaveLength(1)
    await repo.salvarAno(fonte(2025, 2), gerarCasos(2025, 2))
    expect(await repo.fontes()).toHaveLength(2)
  })
})
