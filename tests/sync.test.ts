import { afterEach, describe, expect, it } from 'vitest'
import { FileCache } from '../src/ingestion/file-cache'
import { ESCOPO_IMPORTACAO, VERSAO_IMPORTACAO } from '../src/modules/srag/srag.mapper'
import type { SragRepository } from '../src/modules/srag/srag.repository'
import { criarAmbiente, criarFetchFalso } from './helpers'
import { fonte, gerarCasos } from './mongo-helpers'

const totalDeCasos = async (repo: SragRepository) => (await repo.estatisticas({}))[0]!.estatisticas.total

let limpar: (() => Promise<void>) | undefined
afterEach(async () => {
  await limpar?.()
  limpar = undefined
})

describe('SyncService', () => {
  it('importa o ano, salva cache e não baixa de novo se o arquivo não mudou', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar

    const primeira = await amb.sync.sincronizar()
    expect(primeira).toEqual([{ ano: 2026, situacao: 'atualizado', arquivo: 'INFLUD26-02-11-2026.csv', totalCasos: 5 }])
    expect(await amb.estado.pronto()).toBe(true)

    const [fonte] = await amb.repository.fontes()
    expect(fonte).toMatchObject({
      ano: 2026,
      publicadoEm: '2026-11-02',
      linhasLidas: 7,
      totalCasos: 5,
      linhasDescartadas: 1,
      escopo: ESCOPO_IMPORTACAO,
      versaoImportacao: VERSAO_IMPORTACAO,
    })

    const segunda = await amb.sync.sincronizar()
    expect(segunda[0]?.situacao).toBe('sem_alteracao')
    expect(amb.fetchFn).toHaveBeenCalledTimes(3)

    const forcada = await amb.sync.sincronizar({ forcar: true })
    expect(forcada[0]?.situacao).toBe('atualizado')
  })

  it('reaproveita o cache em disco ao reiniciar', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar
    await amb.sync.sincronizar()

    const reinicio = await criarAmbiente({ config: { dataDir: amb.config.dataDir } })
    expect(await reinicio.sync.carregarCache()).toBe(1)
    expect(await reinicio.estado.pronto()).toBe(true)
    expect(await totalDeCasos(reinicio.repository)).toBe(5)
  })

  it('ignora cache gravado com outro escopo', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar
    await new FileCache(amb.config.dataDir).salvar('MUNICIPIO:280350', fonte(2026, 2), gerarCasos(2026, 2))
    expect(await amb.sync.carregarCache()).toBe(0)
  })

  it('reimporta o ano se ele foi importado com outra versão da leitura, mesmo com o arquivo igual', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar
    const antigo = { ...fonte(2026, 2, 'INFLUD26-02-11-2026.csv'), versaoImportacao: VERSAO_IMPORTACAO - 1 }
    await amb.repository.salvarAno(antigo, gerarCasos(2026, 2))

    const [resultado] = await amb.sync.sincronizar()
    expect(resultado).toMatchObject({ situacao: 'atualizado', totalCasos: 5 })
    expect((await amb.repository.fontes())[0]?.versaoImportacao).toBe(VERSAO_IMPORTACAO)
  })

  it('também reimporta se o escopo gravado for outro', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar
    await amb.repository.salvarAno({ ...fonte(2026, 2, 'INFLUD26-02-11-2026.csv'), escopo: 'MUNICIPIO:280350' }, gerarCasos(2026, 2))
    expect((await amb.sync.sincronizar())[0]?.situacao).toBe('atualizado')
  })

  it('chamadas simultâneas compartilham a mesma execução', async () => {
    const amb = await criarAmbiente()
    limpar = amb.limpar
    const [a, b] = await Promise.all([amb.sync.sincronizar(), amb.sync.sincronizar()])
    expect(a).toBe(b)
    expect(amb.fetchFn).toHaveBeenCalledTimes(2)
  })

  it('registra erro sem derrubar a API quando o OpenDataSUS falha', async () => {
    const fetchQuebrado = (async () => new Response('fora do ar', { status: 503 })) as typeof fetch
    const amb = await criarAmbiente({ fetch: fetchQuebrado })
    limpar = amb.limpar
    const resultado = await amb.sync.sincronizar()
    expect(resultado[0]).toMatchObject({ ano: 2026, situacao: 'erro' })
    expect(amb.sync.status.ultimaExecucao?.sucesso).toBe(false)
    expect(await amb.estado.pronto()).toBe(false)
  })

  it('aponta ano ausente no OpenDataSUS', async () => {
    const amb = await criarAmbiente({ config: { anos: [2025, 2026] }, fetch: criarFetchFalso() })
    limpar = amb.limpar
    const resultado = await amb.sync.sincronizar()
    expect(resultado.find((r) => r.ano === 2025)).toMatchObject({ situacao: 'erro' })
    expect(resultado.find((r) => r.ano === 2026)).toMatchObject({ situacao: 'atualizado' })
  })
})
