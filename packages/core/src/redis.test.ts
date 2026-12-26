import { describe, expect, it, vi } from 'vitest'
import { redisStorage } from './redis'

const answering = (answer: unknown) => vi.fn(async (_command: string[]) => answer)

describe('redisStorage', () => {
  it.each([
    [null, null],
    [undefined, null],
    ['', ''],
    [7, '7'],
  ])('reads the answer %j as %j', async (answer, expected) => {
    // Arrange
    const send = answering(answer)

    // Act
    const value = await redisStorage({ send }).get('k')

    // Assert
    expect(value).toBe(expected)
    expect(send).toHaveBeenCalledWith(['GET', 'k'])
  })

  it('puts the prefix before the key of every command', async () => {
    // Arrange
    const send = answering('2')
    const storage = redisStorage({ send, prefix: 'app:' })

    // Act
    await storage.get('k')
    await storage.set('k', 'v')
    await storage.delete('k')
    const count = await storage.increment?.('k', 60)

    // Assert
    const [get, set, del, evaluate] = send.mock.calls.map(([command]) => command)
    expect([get, set, del]).toEqual([
      ['GET', 'app:k'],
      ['SET', 'app:k', 'v'],
      ['DEL', 'app:k'],
    ])
    expect(evaluate?.slice(2)).toEqual(['1', 'app:k', '60'])
    expect(count).toBe(2)
  })

  it.each([
    [0, '1'],
    [0.2, '1'],
    [1.5, '2'],
    [60, '60'],
  ])('turns a lifetime of %d into %s whole seconds, never zero', async (ttl, seconds) => {
    // Arrange
    const send = answering('1')
    const storage = redisStorage({ send })

    // Act
    await storage.set('k', 'v', ttl)
    await storage.increment?.('k', ttl)

    // Assert
    expect(send.mock.calls[0]?.[0]).toEqual(['SET', 'k', 'v', 'EX', seconds])
    expect(send.mock.calls[1]?.[0].at(-1)).toBe(seconds)
  })

  it('repairs missing TTL in the Lua increment script and rejects non-finite TTL or non-numeric answers', async () => {
    // Arrange
    const okSend = answering('3')
    const storage = redisStorage({ send: okSend })

    // Act
    await storage.increment?.('k', 30)
    const lua = okSend.mock.calls[0]?.[0][1] ?? ''

    // Assert
    expect(lua).toContain("redis.call('TTL', KEYS[1]) == -1")
    await expect(storage.set('k', 'v', Number.NaN)).rejects.toThrow(/ttl/i)
    await expect(storage.increment?.('k', Number.POSITIVE_INFINITY)).rejects.toThrow(/ttl/i)
    await expect(redisStorage({ send: answering(null) }).increment?.('k', 10)).rejects.toThrow()
    await expect(
      redisStorage({ send: answering('not-a-number') }).increment?.('k', 10),
    ).rejects.toThrow()
  })
})
