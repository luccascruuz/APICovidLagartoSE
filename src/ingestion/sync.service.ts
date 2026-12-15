import { monitoramentoNulo, type Monitoramento } from '../observability/monitoramento'
import { mensagemDoErro } from '../shared/errors'
import type { Logger } from '../shared/logger'
import type { ExecucaoSincronizacao, FonteAno, ResultadoAno, SragRepository } from '../modules/srag/srag.repository'
import { ESCOPO_IMPORTACAO, VERSAO_IMPORTACAO } from '../modules/srag/srag.mapper'
import { UF } from '../modules/territorio/sergipe'
import { filtrarPorResidencia } from './csv-ingestor'
import type { FileCache } from './file-cache'
import type { ArquivoRemoto, OpenDataSusClient } from './opendatasus.client'

export type { ResultadoAno } from '../modules/srag/srag.repository'

export interface StatusSincronizacao {
  emAndamento: boolean
  iniciadaEm: string | null
  ultimaExecucao: ExecucaoSincronizacao | null
  ultimoSucessoEm: string | null
  proximaExecucao: string | null
}

export interface SyncOptions {
  anos: number[]
  intervaloHoras: number
  origem: string
}

const LINHAS_POR_AVISO = 500_000
const DIA_MS = 24 * 60 * 60 * 1000
const JANELA_SEM_REFERENCIA_DIAS = 60
const JANELA_MAXIMA_DIAS = 400

function somarDias(data: string, dias: number): string {
  return new Date(Date.parse(`${data.slice(0, 10)}T00:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10)
}

function maisRecente(a: string, b: string): string {
  return a > b ? a : b
}

export class SyncService {
  private execucaoAtual: Promise<ResultadoAno[]> | null = null
  private timer: NodeJS.Timeout | null = null
  private readonly estado: StatusSincronizacao = {
    emAndamento: false,
    iniciadaEm: null,
    ultimaExecucao: null,
    ultimoSucessoEm: null,
    proximaExecucao: null,
  }

  constructor(
    private readonly repository: SragRepository,
    private readonly client: OpenDataSusClient,
    private readonly cache: FileCache | null,
    private readonly opcoes: SyncOptions,
    private readonly logger: Logger,
    private readonly monitoramento: Monitoramento = monitoramentoNulo,
  ) {}

  get status(): StatusSincronizacao {
    return structuredClone(this.estado)
  }

  async carregarCache(): Promise<number> {
    if (!this.cache) return 0
    let carregados = 0
    for (const ano of this.opcoes.anos) {
      try {
        const conteudo = await this.cache.ler(ano, ESCOPO_IMPORTACAO)
        if (!conteudo) continue
        await this.repository.salvarAno(conteudo.fonte, conteudo.casos)
        carregados++
        this.logger.info({ ano, casos: conteudo.casos.length, arquivo: conteudo.fonte.arquivo }, 'Cache carregado')
      } catch (erro) {
        this.logger.warn({ ano, err: erro }, 'Cache local ilegível, será refeito na próxima sincronização')
      }
    }
    return carregados
  }

  sincronizar(opcoes: { forcar?: boolean } = {}): Promise<ResultadoAno[]> {
    if (this.execucaoAtual) return this.execucaoAtual
    this.execucaoAtual = this.executar(opcoes.forcar ?? false).finally(() => {
      this.execucaoAtual = null
    })
    return this.execucaoAtual
  }

  get emAndamento(): boolean {
    return this.execucaoAtual !== null
  }

  agendar(): void {
    const horas = this.opcoes.intervaloHoras
    if (horas <= 0) return
    const intervaloMs = horas * 60 * 60 * 1000
    this.estado.proximaExecucao = new Date(Date.now() + intervaloMs).toISOString()
    this.timer = setInterval(() => {
      this.estado.proximaExecucao = new Date(Date.now() + intervaloMs).toISOString()
      this.sincronizar().catch((erro) => this.logger.error({ err: erro }, 'Falha na sincronização agendada'))
    }, intervaloMs)
    this.timer.unref()
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.estado.proximaExecucao = null
  }

  private async descobrirArquivos(fontesAtuais: Map<number, FonteAno>): Promise<Map<number, ArquivoRemoto>> {
    let erroPagina: unknown
    try {
      return await this.client.descobrirArquivos()
    } catch (erro) {
      erroPagina = erro
    }

    if (this.client.temIndiceRemoto) {
      this.logger.warn({ motivo: mensagemDoErro(erroPagina) }, 'Página do OpenDataSUS indisponível; consultando o índice pela API')
      try {
        const remotos = await this.client.descobrirPeloIndice()
        this.logger.info({ anos: [...remotos.values()].map((r) => `${r.ano}: ${r.arquivo}`) }, 'Arquivos obtidos pelo índice da API')
        return remotos
      } catch (erroIndice) {
        this.logger.warn({ motivo: mensagemDoErro(erroIndice) }, 'Índice pela API indisponível')
      }
    }

    this.logger.warn(
      { motivo: mensagemDoErro(erroPagina) },
      'Procurando os arquivos direto no armazenamento do Ministério',
    )
    const hoje = new Date().toISOString().slice(0, 10)
    const ate = somarDias(hoje, 1)
    const limite = somarDias(hoje, -JANELA_MAXIMA_DIAS)
    const remotos = new Map<number, ArquivoRemoto>()

    for (const ano of this.opcoes.anos) {
      const conhecido = fontesAtuais.get(ano)
      const inicio = conhecido?.publicadoEm ? somarDias(conhecido.publicadoEm, 1) : somarDias(hoje, -JANELA_SEM_REFERENCIA_DIAS)
      const desde = maisRecente(inicio, limite)

      let encontrado: ArquivoRemoto | null = null
      try {
        encontrado = await this.client.procurarArquivoMaisRecente(ano, desde, ate)
      } catch (erro) {
        // Uma consulta que falha (timeout, 5xx do S3) não pode derrubar a descoberta dos outros anos:
        // o ano fica com o arquivo que já está no banco e é procurado de novo na próxima execução.
        this.logger.warn({ ano, motivo: mensagemDoErro(erro) }, 'Falha ao procurar o arquivo do ano no armazenamento do Ministério')
      }
      if (encontrado) remotos.set(ano, encontrado)
      else if (conhecido) {
        remotos.set(ano, { ano, arquivo: conhecido.arquivo, url: conhecido.url, publicadoEm: conhecido.publicadoEm })
      }
    }

    if (remotos.size === 0) throw erroPagina
    this.logger.info(
      { anos: [...remotos.values()].map((r) => `${r.ano}: ${r.arquivo}`) },
      'Arquivos encontrados direto no armazenamento do Ministério',
    )
    return remotos
  }

  private async executar(forcar: boolean): Promise<ResultadoAno[]> {
    const iniciadaEm = new Date().toISOString()
    this.estado.emAndamento = true
    this.estado.iniciadaEm = iniciadaEm
    this.logger.info({ anos: this.opcoes.anos, forcar }, 'Sincronização iniciada')
    this.monitoramento.sincronizacaoIniciada()

    const resultados: ResultadoAno[] = []
    try {
      const fontesAtuais = new Map((await this.repository.fontes()).map((f) => [f.ano, f]))
      const remotos = await this.descobrirArquivos(fontesAtuais)

      for (const ano of this.opcoes.anos) {
        const remoto = remotos.get(ano)
        if (!remoto) {
          resultados.push({ ano, situacao: 'erro', mensagem: 'Arquivo do ano não encontrado no OpenDataSUS' })
          continue
        }
        const atual = fontesAtuais.get(ano)
        const mesmaImportacao =
          atual?.arquivo === remoto.arquivo &&
          atual.escopo === ESCOPO_IMPORTACAO &&
          atual.versaoImportacao === VERSAO_IMPORTACAO
        if (!forcar && mesmaImportacao) {
          resultados.push({ ano, situacao: 'sem_alteracao', arquivo: remoto.arquivo })
          continue
        }

        try {
          const inicio = Date.now()
          this.logger.info({ ano, url: remoto.url }, 'Baixando e filtrando arquivo')
          const stream = await this.client.abrirCsv(remoto.url)
          const { casos, linhasLidas, linhasDescartadas } = await filtrarPorResidencia(stream, {
            prefixoIbge: UF.codigoIbge,
            anoArquivo: ano,
            aoProgredir: (linhas) => {
              if (linhas % LINHAS_POR_AVISO === 0) this.logger.info({ ano, linhas }, 'Lendo CSV nacional')
            },
          })

          const fonte: FonteAno = {
            ano,
            arquivo: remoto.arquivo,
            url: remoto.url,
            publicadoEm: remoto.publicadoEm,
            importadoEm: new Date().toISOString(),
            linhasLidas,
            totalCasos: casos.length,
            linhasDescartadas,
            escopo: ESCOPO_IMPORTACAO,
            versaoImportacao: VERSAO_IMPORTACAO,
          }
          await this.repository.salvarAno(fonte, casos)
          await this.cache?.salvar(ESCOPO_IMPORTACAO, fonte, casos)

          resultados.push({ ano, situacao: 'atualizado', arquivo: remoto.arquivo, totalCasos: casos.length })
          this.logger.info(
            { ano, casos: casos.length, linhasLidas, linhasDescartadas, segundos: Math.round((Date.now() - inicio) / 1000) },
            'Ano importado',
          )
        } catch (erro) {
          this.logger.error({ ano, err: erro }, 'Falha ao importar ano')
          resultados.push({ ano, situacao: 'erro', arquivo: remoto.arquivo, mensagem: mensagemDoErro(erro) })
        }
      }
    } catch (erro) {
      this.logger.error({ err: erro }, 'Falha ao consultar o OpenDataSUS')
      for (const ano of this.opcoes.anos) {
        if (!resultados.some((r) => r.ano === ano)) {
          resultados.push({ ano, situacao: 'erro', mensagem: mensagemDoErro(erro) })
        }
      }
    } finally {
      this.estado.emAndamento = false
      this.estado.iniciadaEm = null
    }

    const finalizadaEm = new Date().toISOString()
    const sucesso = resultados.every((r) => r.situacao !== 'erro')
    const execucao: ExecucaoSincronizacao = { origem: this.opcoes.origem, iniciadaEm, finalizadaEm, sucesso, anos: resultados }
    this.estado.ultimaExecucao = execucao
    if (sucesso) this.estado.ultimoSucessoEm = finalizadaEm
    try {
      await this.repository.registrarSincronizacao(execucao)
    } catch (erro) {
      this.logger.error({ err: erro }, 'Falha ao registrar a sincronização no banco')
      this.monitoramento.erro(erro, { etapa: 'registrar_sincronizacao' })
    }
    this.logger.info({ resultados }, 'Sincronização finalizada')
    this.monitoramento.sincronizacaoFinalizada(resultados)
    return resultados
  }
}
