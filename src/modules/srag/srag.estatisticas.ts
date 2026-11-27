import {
  AGENTE,
  CLASSIFICACAO,
  EVOLUCAO,
  FAIXA_ETARIA,
  SEXO,
  SUPORTE_VENTILATORIO,
  type Agente,
  type Classificacao,
  type Evolucao,
  type FaixaEtaria,
  type Sexo,
  type SuporteVentilatorio,
} from './srag.codes'
import type { CasoSrag } from './srag.types'

export interface Estatisticas {
  total: number
  hospitalizados: number
  internadosUti: number
  primeiroInicioSintomas: string | null
  ultimoInicioSintomas: string | null
  porClassificacao: Record<Classificacao, number>
  porEvolucao: Record<Evolucao, number>
  porSexo: Record<Sexo, number>
  porFaixaEtaria: Record<FaixaEtaria | 'nao_informada', number>
  suporteVentilatorio: Record<SuporteVentilatorio | 'nao_informado', number>
  agentesIdentificados: Record<Agente, number>
}

export type Agrupamento = 'ano' | 'municipio' | 'semana'

export interface GrupoEstatisticas {
  ano?: number
  semana?: number
  municipio?: string
  estatisticas: Estatisticas
}

type CampoCategoria = 'classificacao' | 'evolucao' | 'sexo' | 'faixaEtaria' | 'suporteVentilatorio'
type SaidaCategoria = 'porClassificacao' | 'porEvolucao' | 'porSexo' | 'porFaixaEtaria' | 'suporteVentilatorio'

interface Dimensao {
  saida: SaidaCategoria
  campo: CampoCategoria
  valores: string[]
  semValor?: string
}

const DIMENSOES: Dimensao[] = [
  { saida: 'porClassificacao', campo: 'classificacao', valores: Object.keys(CLASSIFICACAO) },
  { saida: 'porEvolucao', campo: 'evolucao', valores: Object.keys(EVOLUCAO) },
  { saida: 'porSexo', campo: 'sexo', valores: Object.keys(SEXO) },
  { saida: 'porFaixaEtaria', campo: 'faixaEtaria', valores: Object.keys(FAIXA_ETARIA), semValor: 'nao_informada' },
  {
    saida: 'suporteVentilatorio',
    campo: 'suporteVentilatorio',
    valores: Object.keys(SUPORTE_VENTILATORIO),
    semValor: 'nao_informado',
  },
]

const AGENTES = Object.keys(AGENTE) as Agente[]

function zeros(chaves: string[]): Record<string, number> {
  return Object.fromEntries(chaves.map((c) => [c, 0]))
}

export function estatisticasVazias(): Estatisticas {
  const categorias = Object.fromEntries(
    DIMENSOES.map((d) => [d.saida, zeros(d.semValor ? [...d.valores, d.semValor] : d.valores)]),
  )
  return {
    total: 0,
    hospitalizados: 0,
    internadosUti: 0,
    primeiroInicioSintomas: null,
    ultimoInicioSintomas: null,
    ...(categorias as Pick<Estatisticas, SaidaCategoria>),
    agentesIdentificados: zeros(AGENTES) as Record<Agente, number>,
  }
}

export function calcularEstatisticas(casos: Iterable<CasoSrag>): Estatisticas {
  const e = estatisticasVazias()
  for (const caso of casos) {
    e.total++
    if (caso.hospitalizado === 'sim') e.hospitalizados++
    if (caso.uti === 'sim') e.internadosUti++
    if (!e.primeiroInicioSintomas || caso.dataInicioSintomas < e.primeiroInicioSintomas) {
      e.primeiroInicioSintomas = caso.dataInicioSintomas
    }
    if (!e.ultimoInicioSintomas || caso.dataInicioSintomas > e.ultimoInicioSintomas) {
      e.ultimoInicioSintomas = caso.dataInicioSintomas
    }
    for (const d of DIMENSOES) {
      const valor = caso[d.campo] ?? d.semValor
      const contagem = e[d.saida] as Record<string, number>
      if (valor !== undefined && valor in contagem) contagem[valor]!++
    }
    for (const agente of caso.agentes) e.agentesIdentificados[agente]++
  }
  return e
}

function chaveDoGrupo(caso: CasoSrag, agrupamento: Agrupamento | undefined): string {
  if (agrupamento === 'ano') return String(caso.ano)
  if (agrupamento === 'municipio') return caso.municipioResidencia.codigoIbge
  if (agrupamento === 'semana') return `${caso.ano}:${caso.semanaEpidemiologica}`
  return ''
}

function grupoDaChave(chave: string, agrupamento: Agrupamento | undefined): Omit<GrupoEstatisticas, 'estatisticas'> {
  if (agrupamento === 'ano') return { ano: Number(chave) }
  if (agrupamento === 'municipio') return { municipio: chave }
  if (agrupamento === 'semana') {
    const [ano, semana] = chave.split(':')
    return { ano: Number(ano), semana: Number(semana) }
  }
  return {}
}

export function ordenarGrupos(grupos: GrupoEstatisticas[]): GrupoEstatisticas[] {
  return grupos.sort(
    (a, b) =>
      (a.ano ?? 0) - (b.ano ?? 0) ||
      (a.semana ?? 0) - (b.semana ?? 0) ||
      (a.municipio ?? '').localeCompare(b.municipio ?? ''),
  )
}

export function agruparEmMemoria(casos: CasoSrag[], agrupamento?: Agrupamento): GrupoEstatisticas[] {
  if (!agrupamento) return [{ estatisticas: calcularEstatisticas(casos) }]
  const grupos = new Map<string, CasoSrag[]>()
  for (const caso of casos) {
    const chave = chaveDoGrupo(caso, agrupamento)
    const lista = grupos.get(chave)
    if (lista) lista.push(caso)
    else grupos.set(chave, [caso])
  }
  return ordenarGrupos(
    [...grupos].map(([chave, lista]) => ({ ...grupoDaChave(chave, agrupamento), estatisticas: calcularEstatisticas(lista) })),
  )
}

const SEPARADOR = '__'

function contarSe(condicao: unknown) {
  return { $sum: { $cond: [condicao, 1, 0] } }
}

export function acumuladoresMongo(): Record<string, unknown> {
  const acumuladores: Record<string, unknown> = {
    total: { $sum: 1 },
    hospitalizados: contarSe({ $eq: ['$hospitalizado', 'sim'] }),
    internadosUti: contarSe({ $eq: ['$uti', 'sim'] }),
    primeiroInicioSintomas: { $min: '$dataInicioSintomas' },
    ultimoInicioSintomas: { $max: '$dataInicioSintomas' },
  }
  for (const d of DIMENSOES) {
    for (const valor of d.valores) acumuladores[`${d.saida}${SEPARADOR}${valor}`] = contarSe({ $eq: [`$${d.campo}`, valor] })
    if (d.semValor) {
      acumuladores[`${d.saida}${SEPARADOR}${d.semValor}`] = contarSe({ $eq: [{ $ifNull: [`$${d.campo}`, null] }, null] })
    }
  }
  for (const agente of AGENTES) {
    acumuladores[`agentesIdentificados${SEPARADOR}${agente}`] = contarSe({ $in: [agente, { $ifNull: ['$agentes', []] }] })
  }
  return acumuladores
}

export function idDoGrupoMongo(agrupamento?: Agrupamento): unknown {
  if (agrupamento === 'ano') return '$ano'
  if (agrupamento === 'municipio') return '$municipioResidencia.codigoIbge'
  if (agrupamento === 'semana') return { ano: '$ano', semana: '$semanaEpidemiologica' }
  return null
}

export function grupoDeDocumentoMongo(documento: Record<string, unknown>, agrupamento?: Agrupamento): GrupoEstatisticas {
  const e = estatisticasVazias() as unknown as Record<string, unknown>
  for (const [chave, valor] of Object.entries(documento)) {
    if (chave === '_id') continue
    const [saida, categoria] = chave.split(SEPARADOR)
    if (categoria !== undefined) (e[saida!] as Record<string, number>)[categoria] = valor as number
    else e[chave] = valor
  }
  const id = documento._id as { ano: number; semana: number } | number | string | null
  const grupo =
    agrupamento === 'ano'
      ? { ano: id as number }
      : agrupamento === 'municipio'
        ? { municipio: id as string }
        : agrupamento === 'semana'
          ? { ano: (id as { ano: number }).ano, semana: (id as { semana: number }).semana }
          : {}
  return { ...grupo, estatisticas: e as unknown as Estatisticas }
}
