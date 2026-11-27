import { intervaloDaSemana, semanaEpidemiologica, semanasNoAno } from '../../shared/epi-week'
import { MUNICIPIOS, type Municipio } from '../territorio/sergipe'
import type { Agente, Classificacao, Evolucao, FaixaEtaria, Sexo, SuporteVentilatorio } from './srag.codes'
import { estatisticasVazias, type Estatisticas } from './srag.estatisticas'
import type { FiltroCasos, Paginacao, SragRepository } from './srag.repository'

export interface Resumo {
  totalCasos: number
  periodo: { primeiroInicioSintomas: string | null; ultimoInicioSintomas: string | null }
  hospitalizados: number
  internadosUti: number
  obitosSrag: number
  obitosOutrasCausas: number
  casosEmAberto: number
  porClassificacao: Record<Classificacao, number>
  porEvolucao: Record<Evolucao, number>
  porSexo: Record<Sexo, number>
  porFaixaEtaria: Record<FaixaEtaria | 'nao_informada', number>
  suporteVentilatorio: Record<SuporteVentilatorio | 'nao_informado', number>
  agentesIdentificados: Record<Agente, number>
}

export interface PontoSemanal {
  semana: number
  inicio: string
  fim: string
  casos: number
  obitosSrag: number
  internadosUti: number
  mediaMovel: number | null
}

export interface ComparativoAno {
  ano: number
  parcial: boolean
  semanasNoPeriodo: number
  totalCasos: number
  mediaSemanal: number
  hospitalizados: number
  internadosUti: number
  obitosSrag: number
  casosEmAberto: number
  porClassificacao: Record<Classificacao, number>
  agentesIdentificados: Record<Agente, number>
  comparacaoAnoAnterior: {
    criterio: 'ano_inteiro' | 'mesmo_periodo'
    semanas: number
    casosAnoAnterior: number
    casosNestePeriodo: number
    variacaoPercentual: number | null
  } | null
}

export interface CasosMunicipio {
  municipio: Municipio
  totalCasos: number
  percentualDoEstado: number
  hospitalizados: number
  internadosUti: number
  obitosSrag: number
  casosEmAberto: number
  porClassificacao: Record<Classificacao, number>
}

export type OrdemMunicipios = 'casos' | 'obitos' | 'uti' | 'nome'

function percentual(atual: number, anterior: number): number | null {
  if (anterior === 0) return null
  return Math.round(((atual - anterior) / anterior) * 1000) / 10
}

export function paraResumo(e: Estatisticas): Resumo {
  return {
    totalCasos: e.total,
    periodo: { primeiroInicioSintomas: e.primeiroInicioSintomas, ultimoInicioSintomas: e.ultimoInicioSintomas },
    hospitalizados: e.hospitalizados,
    internadosUti: e.internadosUti,
    obitosSrag: e.porEvolucao.obito,
    obitosOutrasCausas: e.porEvolucao.obito_outras_causas,
    casosEmAberto: e.porEvolucao.em_aberto,
    porClassificacao: e.porClassificacao,
    porEvolucao: e.porEvolucao,
    porSexo: e.porSexo,
    porFaixaEtaria: e.porFaixaEtaria,
    suporteVentilatorio: e.suporteVentilatorio,
    agentesIdentificados: e.agentesIdentificados,
  }
}

export class SragService {
  constructor(
    private readonly repository: SragRepository,
    private readonly hoje: () => Date = () => new Date(),
  ) {}

  private semanaAtual() {
    return semanaEpidemiologica(this.hoje().toISOString().slice(0, 10))
  }

  buscarCasos(filtro: FiltroCasos, paginacao: Paginacao) {
    return this.repository.buscar(filtro, paginacao)
  }

  buscarCaso(id: string) {
    return this.repository.buscarPorId(id)
  }

  fontes() {
    return this.repository.fontes()
  }

  async resumo(filtro: FiltroCasos): Promise<Resumo> {
    const [grupo] = await this.repository.estatisticas(filtro)
    return paraResumo(grupo?.estatisticas ?? estatisticasVazias())
  }

  async porMunicipio(filtro: FiltroCasos, ordem: OrdemMunicipios): Promise<CasosMunicipio[]> {
    const grupos = await this.repository.estatisticas(filtro, 'municipio')
    const porCodigo = new Map(grupos.map((g) => [g.municipio, g.estatisticas]))
    const totalEstado = grupos.reduce((soma, g) => soma + g.estatisticas.total, 0)
    const municipios = filtro.municipios?.length
      ? MUNICIPIOS.filter((m) => filtro.municipios!.includes(m.codigoIbge))
      : MUNICIPIOS

    const linhas = municipios.map((municipio): CasosMunicipio => {
      const e = porCodigo.get(municipio.codigoIbge) ?? estatisticasVazias()
      return {
        municipio,
        totalCasos: e.total,
        percentualDoEstado: totalEstado ? Math.round((e.total / totalEstado) * 1000) / 10 : 0,
        hospitalizados: e.hospitalizados,
        internadosUti: e.internadosUti,
        obitosSrag: e.porEvolucao.obito,
        casosEmAberto: e.porEvolucao.em_aberto,
        porClassificacao: e.porClassificacao,
      }
    })

    const criterio: Record<OrdemMunicipios, (l: CasosMunicipio) => number> = {
      casos: (l) => l.totalCasos,
      obitos: (l) => l.obitosSrag,
      uti: (l) => l.internadosUti,
      nome: () => 0,
    }
    return linhas.sort(
      (a, b) => criterio[ordem](b) - criterio[ordem](a) || a.municipio.nome.localeCompare(b.municipio.nome, 'pt-BR'),
    )
  }

  async comparativoAnual(filtro: Omit<FiltroCasos, 'anos'>): Promise<ComparativoAno[]> {
    const atual = this.semanaAtual()
    const [fontes, porAno, ateSemanaAtual] = await Promise.all([
      this.repository.fontes(),
      this.repository.estatisticas(filtro, 'ano'),
      this.repository.estatisticas({ ...filtro, anos: [atual.ano - 1, atual.ano], semanaFim: atual.semana }, 'ano'),
    ])
    const estatisticasDoAno = (ano: number) => porAno.find((g) => g.ano === ano)?.estatisticas ?? estatisticasVazias()
    const casosAteSemanaAtual = (ano: number) => ateSemanaAtual.find((g) => g.ano === ano)?.estatisticas.total ?? 0

    const linhas: ComparativoAno[] = fontes.map(({ ano }) => {
      const e = estatisticasDoAno(ano)
      const parcial = ano >= atual.ano
      const semanas = parcial ? Math.max(atual.semana, 1) : semanasNoAno(ano)
      return {
        ano,
        parcial,
        semanasNoPeriodo: semanas,
        totalCasos: e.total,
        mediaSemanal: Math.round((e.total / semanas) * 100) / 100,
        hospitalizados: e.hospitalizados,
        internadosUti: e.internadosUti,
        obitosSrag: e.porEvolucao.obito,
        casosEmAberto: e.porEvolucao.em_aberto,
        porClassificacao: e.porClassificacao,
        agentesIdentificados: e.agentesIdentificados,
        comparacaoAnoAnterior: null,
      }
    })

    for (const linha of linhas) {
      const anterior = linhas.find((l) => l.ano === linha.ano - 1)
      if (!anterior) continue
      const semanas = linha.parcial ? linha.semanasNoPeriodo : semanasNoAno(linha.ano)
      const casosNestePeriodo = linha.parcial ? casosAteSemanaAtual(linha.ano) : linha.totalCasos
      const casosAnoAnterior = linha.parcial ? casosAteSemanaAtual(anterior.ano) : anterior.totalCasos
      linha.comparacaoAnoAnterior = {
        criterio: linha.parcial ? 'mesmo_periodo' : 'ano_inteiro',
        semanas,
        casosAnoAnterior,
        casosNestePeriodo,
        variacaoPercentual: percentual(casosNestePeriodo, casosAnoAnterior),
      }
    }

    return linhas
  }

  async serieSemanal(ano: number, filtro: FiltroCasos, janela: number): Promise<PontoSemanal[]> {
    const grupos = await this.repository.estatisticas({ ...filtro, anos: [ano] }, 'semana')

    const atual = this.semanaAtual()
    const ultimaSemana = ano < atual.ano ? semanasNoAno(ano) : ano === atual.ano ? atual.semana : 0
    const maiorSemanaComDados = grupos.reduce((max, g) => Math.max(max, g.semana ?? 0), 0)
    const total = Math.max(ultimaSemana, maiorSemanaComDados)

    const pontos: PontoSemanal[] = Array.from({ length: total }, (_, i) => ({
      semana: i + 1,
      ...intervaloDaSemana(ano, i + 1),
      casos: 0,
      obitosSrag: 0,
      internadosUti: 0,
      mediaMovel: null,
    }))

    for (const grupo of grupos) {
      const ponto = pontos[(grupo.semana ?? 0) - 1]
      if (!ponto) continue
      ponto.casos = grupo.estatisticas.total
      ponto.obitosSrag = grupo.estatisticas.porEvolucao.obito
      ponto.internadosUti = grupo.estatisticas.internadosUti
    }

    pontos.forEach((ponto, i) => {
      if (i + 1 < janela) return
      const soma = pontos.slice(i + 1 - janela, i + 1).reduce((s, p) => s + p.casos, 0)
      ponto.mediaMovel = Math.round((soma / janela) * 100) / 100
    })

    return pontos
  }
}
