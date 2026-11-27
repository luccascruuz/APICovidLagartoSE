import { describe, expect, it, vi } from 'vitest'
import { conectarComRetentativas } from '../src/container'

const semEspera = async () => undefined

describe('conectarComRetentativas', () => {
  it('tenta de novo em falhas de DNS e rede até conectar', async () => {
    const connect = vi
      .fn()
      .mockRejectedValueOnce(new Error('querySrv ESERVFAIL _mongodb._tcp.cluster0.exemplo.mongodb.net'))
      .mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND cluster0.exemplo.mongodb.net'))
      .mockResolvedValueOnce(undefined)
    const aoFalhar = vi.fn()
    await conectarComRetentativas({ connect } as never, { esperar: semEspera, aoFalhar })
    expect(connect).toHaveBeenCalledTimes(3)
    expect(aoFalhar).toHaveBeenCalledTimes(2)
  })

  it('não insiste em erro que não é de rede, como senha errada', async () => {
    const connect = vi.fn().mockRejectedValue(new Error('bad auth : Authentication failed.'))
    await expect(conectarComRetentativas({ connect } as never, { esperar: semEspera })).rejects.toThrow('bad auth')
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('desiste depois do limite de tentativas', async () => {
    const connect = vi.fn().mockRejectedValue(new Error('querySrv ESERVFAIL x'))
    const esperas: number[] = []
    await expect(
      conectarComRetentativas({ connect } as never, { tentativas: 4, esperar: async (ms) => void esperas.push(ms) }),
    ).rejects.toThrow('ESERVFAIL')
    expect(connect).toHaveBeenCalledTimes(4)
    expect(esperas).toEqual([2000, 4000, 6000])
  })
})
