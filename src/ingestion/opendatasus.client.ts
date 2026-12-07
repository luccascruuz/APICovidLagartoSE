import { Readable } from 'node:stream'

export type FetchFn = typeof fetch

export interface ArquivoRemoto {
  ano: number
  arquivo: string
  url: string
  publicadoEm: string | null
}

export interface OpcoesDownload {
  tentativas: number
  esperar: (ms: number) => Promise<void>
  aoRetomar?: (info: { url: string; bytesRecebidos: number; tentativa: number; erro: unknown }) => void
}

const REGEX_CSV = /https:\/\/[^"'\s<>]+\/SRAG\/(\d{4})\/(INFLUD\d{2}-(\d{2})-(\d{2})-(\d{4})\.csv)/g

const TIMEOUT_PAGINA_MS = 30_000
const TIMEOUT_INDICE_MS = 90_000
const TIMEOUT_CONEXAO_MS = 60_000
const TIMEOUT_CONSULTA_ARQUIVO_MS = 15_000
const CONSULTAS_SIMULTANEAS = 16
const DIA_MS = 24 * 60 * 60 * 1000

export const BASE_ARQUIVOS_SRAG = 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG'

export function nomeDoArquivo(ano: number, publicadoEm: string): string {
  const [aaaa, mm, dd] = publicadoEm.split('-')
  return `INFLUD${String(ano).slice(2)}-${dd}-${mm}-${aaaa}.csv`
}

export function datasEntre(desde: string, ate: string): string[] {
  const datas: string[] = []
  for (let t = Date.parse(`${ate}T00:00:00Z`); t >= Date.parse(`${desde}T00:00:00Z`); t -= DIA_MS) {
    datas.push(new Date(t).toISOString().slice(0, 10))
  }
  return datas
}

const opcoesPadrao: OpcoesDownload = {
  tentativas: 8,
  esperar: (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
}

export class DownloadInterrompidoError extends Error {}

export interface OpcoesFontes {
  baseArquivos?: string
  indiceUrl?: string
}

export function extrairArquivos(html: string): Map<number, ArquivoRemoto> {
  const porAno = new Map<number, ArquivoRemoto>()
  for (const [url, ano, arquivo, dia, mes, anoPublicacao] of html.matchAll(REGEX_CSV)) {
    const candidato: ArquivoRemoto = {
      ano: Number(ano),
      arquivo: arquivo!,
      url,
      publicadoEm: `${anoPublicacao}-${mes}-${dia}`,
    }
    const atual = porAno.get(candidato.ano)
    if (!atual || (candidato.publicadoEm ?? '') > (atual.publicadoEm ?? '')) porAno.set(candidato.ano, candidato)
  }
  return porAno
}

function comTimeoutDeConexao(): { signal: AbortSignal; conectou: () => void } {
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(new Error('Tempo esgotado ao conectar')), TIMEOUT_CONEXAO_MS)
  return { signal: controle.signal, conectou: () => clearTimeout(timer) }
}

export class OpenDataSusClient {
  private readonly download: OpcoesDownload

  constructor(
    private readonly datasetUrl: string,
    private readonly fetchFn: FetchFn = fetch,
    download: Partial<OpcoesDownload> = {},
    fontes: OpcoesFontes = {},
  ) {
    this.download = { ...opcoesPadrao, ...download }
    this.baseArquivos = fontes.baseArquivos ?? BASE_ARQUIVOS_SRAG
    this.indiceUrl = fontes.indiceUrl
  }

  private readonly baseArquivos: string
  private readonly indiceUrl: string | undefined

  get temIndiceRemoto(): boolean {
    return this.indiceUrl !== undefined
  }

  async descobrirPeloIndice(): Promise<Map<number, ArquivoRemoto>> {
    if (!this.indiceUrl) throw new Error('Índice remoto não configurado (OPENDATASUS_INDICE_URL)')
    const resposta = await this.fetchFn(this.indiceUrl, {
      signal: AbortSignal.timeout(TIMEOUT_INDICE_MS),
      headers: { accept: 'application/json' },
    })
    if (!resposta.ok) throw new Error(`Índice remoto respondeu ${resposta.status}`)
    const corpo = (await resposta.json()) as { dados?: { arquivos?: { url?: unknown }[] } }
    const urls = (corpo.dados?.arquivos ?? [])
      .map((a) => a.url)
      .filter((url): url is string => typeof url === 'string' && url.startsWith(`${this.baseArquivos}/`))
    const arquivos = extrairArquivos(urls.join('\n'))
    if (arquivos.size === 0) throw new Error('Índice remoto não trouxe nenhum arquivo válido do OpenDataSUS')
    return arquivos
  }

  urlDoArquivo(ano: number, publicadoEm: string): string {
    return `${this.baseArquivos}/${ano}/${nomeDoArquivo(ano, publicadoEm)}`
  }

  private async existe(url: string): Promise<boolean> {
    const resposta = await this.fetchFn(url, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_CONSULTA_ARQUIVO_MS) })
    if (resposta.ok) return true
    if (resposta.status === 403 || resposta.status === 404) return false
    throw new Error(`Armazenamento do Ministério respondeu ${resposta.status} ao consultar ${url}`)
  }

  async procurarArquivoMaisRecente(ano: number, desde: string, ate: string): Promise<ArquivoRemoto | null> {
    const datas = datasEntre(desde, ate)
    for (let i = 0; i < datas.length; i += CONSULTAS_SIMULTANEAS) {
      const lote = datas.slice(i, i + CONSULTAS_SIMULTANEAS)
      const encontrados = await Promise.all(lote.map((data) => this.existe(this.urlDoArquivo(ano, data))))
      const indice = encontrados.indexOf(true)
      if (indice >= 0) {
        const publicadoEm = lote[indice]!
        return { ano, arquivo: nomeDoArquivo(ano, publicadoEm), url: this.urlDoArquivo(ano, publicadoEm), publicadoEm }
      }
    }
    return null
  }

  async descobrirArquivos(): Promise<Map<number, ArquivoRemoto>> {
    const resposta = await this.fetchFn(this.datasetUrl, {
      signal: AbortSignal.timeout(TIMEOUT_PAGINA_MS),
      headers: { accept: 'text/html' },
    })
    if (!resposta.ok) throw new Error(`OpenDataSUS respondeu ${resposta.status} ao listar os arquivos de SRAG`)
    const arquivos = extrairArquivos(await resposta.text())
    if (arquivos.size === 0) {
      throw new Error('Nenhum CSV de SRAG encontrado na página do OpenDataSUS (o layout da página pode ter mudado)')
    }
    return arquivos
  }

  async abrirCsv(url: string): Promise<Readable> {
    const { tentativas, esperar, aoRetomar } = this.download
    const fetchFn = this.fetchFn
    let recebidos = 0
    let etag: string | null = null

    const conectar = async (): Promise<Response> => {
      const headers: Record<string, string> = {}
      if (recebidos > 0) {
        headers.range = `bytes=${recebidos}-`
        if (etag) headers['if-range'] = etag
      }
      const { signal, conectou } = comTimeoutDeConexao()
      try {
        const resposta = await fetchFn(url, { headers, signal })
        conectou()
        return resposta
      } catch (erro) {
        conectou()
        throw erro
      }
    }

    const validar = (resposta: Response) => {
      if (recebidos === 0) {
        if (!resposta.ok || !resposta.body) throw new Error(`Falha ao baixar ${url}: HTTP ${resposta.status}`)
        etag = resposta.headers.get('etag')
        return
      }
      if (resposta.status !== 206 || !resposta.body) {
        throw new DownloadInterrompidoError(
          `Não foi possível retomar o download de ${url} (HTTP ${resposta.status}). O arquivo pode ter sido trocado durante o download.`,
        )
      }
    }

    const primeira = await conectar()
    validar(primeira)

    async function* bytes(): AsyncGenerator<Buffer> {
      let resposta: Response | null = primeira
      let falhas = 0
      while (true) {
        try {
          if (!resposta) {
            resposta = await conectar()
            validar(resposta)
          }
          for await (const pedaco of resposta.body as unknown as AsyncIterable<Uint8Array>) {
            recebidos += pedaco.byteLength
            falhas = 0
            yield Buffer.from(pedaco.buffer, pedaco.byteOffset, pedaco.byteLength)
          }
          return
        } catch (erro) {
          if (erro instanceof DownloadInterrompidoError) throw erro
          falhas++
          if (falhas > tentativas) {
            throw new DownloadInterrompidoError(
              `Download de ${url} interrompido ${falhas} vezes seguidas (${recebidos} bytes recebidos): ${(erro as Error).message}`,
            )
          }
          aoRetomar?.({ url, bytesRecebidos: recebidos, tentativa: falhas, erro })
          resposta = null
          await esperar(Math.min(30_000, 1000 * 2 ** (falhas - 1)))
        }
      }
    }

    return Readable.from(bytes(), { objectMode: false })
  }
}
