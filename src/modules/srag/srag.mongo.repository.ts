import type { Collection, Db, Document, Filter, MongoClient } from 'mongodb'
import {
  acumuladoresMongo,
  grupoDeDocumentoMongo,
  idDoGrupoMongo,
  ordenarGrupos,
  type Agrupamento,
  type GrupoEstatisticas,
} from './srag.estatisticas'
import {
  removerDuplicados,
  type ExecucaoSincronizacao,
  type FiltroCasos,
  type FonteAno,
  type Paginacao,
  type SragRepository,
} from './srag.repository'
import type { CasoSrag } from './srag.types'

type DocumentoFonte = FonteAno & { _id: number }

export const COLECOES = {
  casos: 'casos',
  fontes: 'fontes',
  sincronizacoes: 'sincronizacoes',
} as const

const SEM_ID = { projection: { _id: 0 } } as const
const LOTE_INSERCAO = 1000

export function filtroMongo(f: FiltroCasos): Filter<CasoSrag> {
  const filtro: Filter<CasoSrag> = {}
  if (f.anos?.length) filtro.ano = { $in: f.anos }
  if (f.municipios?.length) filtro['municipioResidencia.codigoIbge'] = { $in: f.municipios }
  if (f.semanaInicio !== undefined || f.semanaFim !== undefined) {
    filtro.semanaEpidemiologica = {
      ...(f.semanaInicio !== undefined ? { $gte: f.semanaInicio } : {}),
      ...(f.semanaFim !== undefined ? { $lte: f.semanaFim } : {}),
    }
  }
  if (f.dataInicio || f.dataFim) {
    filtro.dataInicioSintomas = {
      ...(f.dataInicio ? { $gte: f.dataInicio } : {}),
      ...(f.dataFim ? { $lte: f.dataFim } : {}),
    }
  }
  if (f.classificacao?.length) filtro.classificacao = { $in: f.classificacao }
  if (f.evolucao?.length) filtro.evolucao = { $in: f.evolucao }
  if (f.sexo?.length) filtro.sexo = { $in: f.sexo }
  if (f.faixaEtaria?.length) filtro.faixaEtaria = { $in: f.faixaEtaria }
  if (f.hospitalizado) filtro.hospitalizado = f.hospitalizado
  if (f.uti) filtro.uti = f.uti
  if (f.agente?.length) filtro.agentes = { $in: f.agente }
  return filtro
}

export interface OpcoesMongoRepository {
  validadeFontesMs?: number
  agora?: () => number
}

export class MongoSragRepository implements SragRepository {
  private readonly casos: Collection<CasoSrag>
  private readonly colecaoFontes: Collection<DocumentoFonte>
  private readonly colecaoSincronizacoes: Collection<ExecucaoSincronizacao>
  private indices: Promise<void> | null = null
  private fontesEmMemoria: { valor: Promise<FonteAno[]>; lidoEm: number } | null = null
  private readonly validadeFontesMs: number
  private readonly agora: () => number

  constructor(
    private readonly client: MongoClient,
    db: Db,
    opcoes: OpcoesMongoRepository = {},
  ) {
    this.casos = db.collection<CasoSrag>(COLECOES.casos)
    this.colecaoFontes = db.collection<DocumentoFonte>(COLECOES.fontes)
    this.colecaoSincronizacoes = db.collection<ExecucaoSincronizacao>(COLECOES.sincronizacoes)
    this.validadeFontesMs = opcoes.validadeFontesMs ?? 30_000
    this.agora = opcoes.agora ?? Date.now
  }

  garantirIndices(): Promise<void> {
    this.indices ??= (async () => {
      await this.casos.createIndexes([
        { key: { ano: 1, id: 1 }, name: 'ano_id', unique: true },
        { key: { id: 1 }, name: 'id' },
        { key: { ano: 1, dataInicioSintomas: 1, id: 1 }, name: 'ordem_padrao' },
        { key: { ano: 1, semanaEpidemiologica: 1 }, name: 'ano_semana' },
        { key: { 'municipioResidencia.codigoIbge': 1, ano: 1 }, name: 'municipio_ano' },
        { key: { classificacao: 1 }, name: 'classificacao' },
        { key: { evolucao: 1 }, name: 'evolucao' },
      ])
      await this.colecaoSincronizacoes.createIndex({ finalizadaEm: -1 }, { name: 'finalizada_em' })
    })().catch((erro: unknown) => {
      this.indices = null
      throw erro
    })
    return this.indices
  }

  async salvarAno(fonte: FonteAno, casos: CasoSrag[]): Promise<void> {
    await this.garantirIndices()
    const unicos = removerDuplicados(casos)
    const sessao = this.client.startSession()
    try {
      await sessao.withTransaction(async () => {
        await this.casos.deleteMany({ ano: fonte.ano }, { session: sessao })
        for (let i = 0; i < unicos.length; i += LOTE_INSERCAO) {
          const lote = unicos.slice(i, i + LOTE_INSERCAO).map((c) => ({ ...c }))
          await this.casos.insertMany(lote, { session: sessao, ordered: false })
        }
        await this.colecaoFontes.replaceOne(
          { _id: fonte.ano },
          { ...fonte, totalCasos: unicos.length },
          { upsert: true, session: sessao },
        )
      })
    } finally {
      await sessao.endSession()
      this.fontesEmMemoria = null
    }
  }

  async listar(filtro: FiltroCasos): Promise<CasoSrag[]> {
    return this.casos.find(filtroMongo(filtro), SEM_ID).sort({ ano: 1, dataInicioSintomas: 1, id: 1 }).toArray()
  }

  async estatisticas(filtro: FiltroCasos, agrupamento?: Agrupamento): Promise<GrupoEstatisticas[]> {
    const pipeline: Document[] = [
      { $match: filtroMongo(filtro) },
      { $group: { _id: idDoGrupoMongo(agrupamento), ...acumuladoresMongo() } },
    ]
    const documentos = await this.casos.aggregate<Record<string, unknown>>(pipeline).toArray()
    const grupos = documentos.map((d) => grupoDeDocumentoMongo(d, agrupamento))
    if (!agrupamento && grupos.length === 0) {
      return [grupoDeDocumentoMongo({ _id: null, total: 0, hospitalizados: 0, internadosUti: 0 })]
    }
    return ordenarGrupos(grupos)
  }

  async buscar(filtro: FiltroCasos, { pagina, limite, ordem }: Paginacao) {
    const consulta = filtroMongo(filtro)
    const direcao = ordem === 'asc' ? 1 : -1
    const [itens, total] = await Promise.all([
      this.casos
        .find(consulta, SEM_ID)
        .sort({ ano: direcao, dataInicioSintomas: direcao, id: direcao })
        .skip((pagina - 1) * limite)
        .limit(limite)
        .toArray(),
      this.casos.countDocuments(consulta),
    ])
    return { itens, total }
  }

  async buscarPorId(id: string): Promise<CasoSrag | null> {
    return this.casos.findOne({ id }, { ...SEM_ID, sort: { ano: 1 } })
  }

  fontes(): Promise<FonteAno[]> {
    const agora = this.agora()
    if (this.fontesEmMemoria && agora - this.fontesEmMemoria.lidoEm < this.validadeFontesMs) {
      return this.fontesEmMemoria.valor
    }
    const valor = this.colecaoFontes
      .find({}, SEM_ID)
      .sort({ ano: 1 })
      .toArray()
      .then((documentos) => documentos as FonteAno[])
    this.fontesEmMemoria = { valor, lidoEm: agora }
    valor.catch(() => {
      this.fontesEmMemoria = null
    })
    return valor
  }

  async registrarSincronizacao(execucao: ExecucaoSincronizacao): Promise<void> {
    await this.garantirIndices()
    await this.colecaoSincronizacoes.insertOne({ ...execucao })
  }

  async sincronizacoes(limite: number): Promise<ExecucaoSincronizacao[]> {
    return this.colecaoSincronizacoes.find({}, SEM_ID).sort({ finalizadaEm: -1 }).limit(limite).toArray()
  }

  async ultimoSucessoSincronizacao(): Promise<string | null> {
    const execucao = await this.colecaoSincronizacoes.findOne(
      { sucesso: true },
      { projection: { _id: 0, finalizadaEm: 1 }, sort: { finalizadaEm: -1 } },
    )
    return execucao?.finalizadaEm ?? null
  }
}
