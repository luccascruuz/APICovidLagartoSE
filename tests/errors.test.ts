import { describe, expect, it } from 'vitest'
import { mensagemDoErro } from '../src/shared/errors'

describe('mensagemDoErro', () => {
  it('junta a causa de baixo nível que o fetch esconde em "fetch failed"', () => {
    const erro = new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 189.28.130.6:443') })
    expect(mensagemDoErro(erro)).toBe('fetch failed (connect ECONNREFUSED 189.28.130.6:443)')
  })

  it('sem causa, devolve só a mensagem', () => {
    expect(mensagemDoErro(new Error('HTTP 503'))).toBe('HTTP 503')
  })

  it('não repete a causa quando ela já está na mensagem', () => {
    expect(mensagemDoErro(new Error('falhou: timeout', { cause: new Error('timeout') }))).toBe('falhou: timeout')
  })

  it('aceita valores que não são Error', () => {
    expect(mensagemDoErro('texto')).toBe('texto')
  })
})
