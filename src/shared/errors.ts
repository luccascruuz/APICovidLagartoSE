import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import type { Logger } from './logger'

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly codigo: string,
    message: string,
    public readonly detalhes?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const naoEncontrado = (mensagem = 'Recurso não encontrado') => new AppError(404, 'NAO_ENCONTRADO', mensagem)

export const rotaNaoEncontrada: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROTA_NAO_ENCONTRADA', `Rota ${req.method} ${req.path} não existe. Veja /docs.`))
}

export function tratadorDeErros(
  logger: Logger,
  aoErroInterno: (erro: unknown, contexto: Record<string, unknown>) => void = () => undefined,
): ErrorRequestHandler {
  return (err, req, res, _next) => {
    res.setHeader('Cache-Control', 'no-store')
    if (err instanceof ZodError) {
      res.status(400).json({
        erro: {
          codigo: 'PARAMETROS_INVALIDOS',
          mensagem: 'Parâmetros inválidos',
          detalhes: err.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
        },
      })
      return
    }

    if (err instanceof AppError) {
      res.status(err.status).json({
        erro: { codigo: err.codigo, mensagem: err.message, ...(err.detalhes ? { detalhes: err.detalhes } : {}) },
      })
      return
    }

    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ erro: { codigo: 'JSON_INVALIDO', mensagem: 'Corpo da requisição não é um JSON válido' } })
      return
    }

    logger.error({ err, metodo: req.method, rota: req.originalUrl }, 'Erro não tratado')
    aoErroInterno(err, { metodo: req.method, rota: req.originalUrl })
    res.status(500).json({ erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' } })
  }
}

/**
 * Mensagem do erro com a causa de baixo nível, quando houver.
 * O `fetch` do Node diz só "fetch failed"; o motivo real (ECONNREFUSED, ETIMEDOUT, certificado...)
 * fica em `erro.cause`. Sem isso, o Sentry e o histórico de sincronizações mostram só "fetch failed".
 */
export function mensagemDoErro(erro: unknown): string {
  if (!(erro instanceof Error)) return String(erro)
  const causa = erro.cause instanceof Error ? erro.cause.message : typeof erro.cause === 'string' ? erro.cause : ''
  if (!causa || erro.message.includes(causa)) return erro.message
  return `${erro.message} (${causa})`
}
