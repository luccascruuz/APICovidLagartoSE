import { describe, expect, it } from 'vitest'
import { parseAnos, resolverTrustProxy } from '../src/config/env'

describe('parseAnos', () => {
  it('vazio = ano atual e anterior', () => {
    expect(parseAnos('', 2026)).toEqual([2025, 2026])
    expect(parseAnos(undefined, 2026)).toEqual([2025, 2026])
  })

  it('aceita lista e intervalos', () => {
    expect(parseAnos('2019-2021,2026', 2026)).toEqual([2019, 2020, 2021, 2026])
    expect(parseAnos(' 2025 , 2024 ', 2026)).toEqual([2024, 2025])
  })

  it('aceita "atual" como o ano corrente', () => {
    expect(parseAnos('2019-atual', 2026)).toEqual([2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026])
    expect(parseAnos('ATUAL', 2027)).toEqual([2027])
  })

  it('rejeita anos fora do SIVEP-Gripe ou mal formatados', () => {
    expect(() => parseAnos('2018', 2026)).toThrow()
    expect(() => parseAnos('2027', 2026)).toThrow()
    expect(() => parseAnos('2026-2024', 2026)).toThrow()
    expect(() => parseAnos('vinte', 2026)).toThrow()
  })
})

describe('resolverTrustProxy', () => {
  it('na Vercel, sem TRUST_PROXY, confia no proxy da Vercel', () => {
    expect(resolverTrustProxy(undefined, { VERCEL: '1' })).toBe(1)
  })

  it('fora da Vercel, sem TRUST_PROXY, não confia em proxy nenhum', () => {
    expect(resolverTrustProxy(undefined, {})).toBe(false)
  })

  it('TRUST_PROXY definido sempre vence, inclusive "false" na Vercel', () => {
    expect(resolverTrustProxy('loopback', { VERCEL: '1' })).toBe('loopback')
    expect(resolverTrustProxy(false, { VERCEL: '1' })).toBe(false)
  })
})
