import { redisStorage } from '@authward/core/redis'
import { runSecondaryStorageSuite } from '@authward/test-utils'
import { expect, it } from 'vitest'

/** A stand-in for a Redis server: the four commands the storage sends, with real expiry. */
function fakeRedis() {
  let clock = Date.now()
  const data = new Map<string, { value: string; until: number }>()
  const live = (key: string) => {
    const entry = data.get(key)
    if (entry && entry.until <= clock) data.delete(key)
    return data.get(key)
  }
  const sent: string[][] = []
  const commands: Record<string, (args: string[]) => unknown> = {
    GET: ([key = '']) => live(key)?.value ?? null,
    DEL: ([key = '']) => (data.delete(key) ? 1 : 0),
    SET: ([key = '', value = '', option, seconds]) => {
      const until = option === 'EX' ? clock + Number(seconds) * 1000 : Number.POSITIVE_INFINITY
      data.set(key, { value, until })
      return 'OK'
    },
    EVAL: ([, , key = '', seconds]) => {
      const old = live(key)
      const count = Number(old?.value ?? 0) + 1
      data.set(key, { value: String(count), until: old?.until ?? clock + Number(seconds) * 1000 })
      return count
    },
  }
  const send = async (command: string[]): Promise<unknown> => {
    sent.push(command)
    const [name = '', ...args] = command
    const run = commands[name]
    if (!run) throw new Error(`Unexpected command ${name}`)
    return run(args)
  }
  const advance = (ms: number): void => {
    clock += ms
  }
  return { send, sent, advance }
}

let server = fakeRedis()
runSecondaryStorageSuite({
  name: 'redisStorage',
  make: () => {
    server = fakeRedis()
    return redisStorage({ send: server.send })
  },
  advanceTime: (ms) => server.advance(ms),
})

it('puts the prefix before every key', async () => {
  // Arrange
  const redis = fakeRedis()
  const storage = redisStorage({ send: redis.send, prefix: 'app:' })

  // Act
  await storage.set('a', '1', 0.2)
  await storage.increment?.('b', 60)
  await storage.delete('a')

  // Assert
  expect(redis.sent[0]).toEqual(['SET', 'app:a', '1', 'EX', '1'])
  expect(redis.sent[1]?.slice(2)).toEqual(['1', 'app:b', '60'])
  expect(redis.sent[2]).toEqual(['DEL', 'app:a'])
})
