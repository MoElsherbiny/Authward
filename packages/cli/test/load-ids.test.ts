import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadAuth } from '../src/load-config'

const fixtures = join(import.meta.dirname, 'fixtures')

/** Loads a config whose ids are made by `strategy`, written as source text. */
async function idsFor(strategy: string): Promise<string> {
  const name = `generated-ids-${strategy.replace(/\W/g, '')}.ts`
  mkdirSync(join(fixtures, 'generated'), { recursive: true })
  writeFileSync(
    join(fixtures, 'generated', name),
    `import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
export default createAuth({
  secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
  database: memoryAdapter(),
  advanced: { generateId: ${strategy} },
})\n`,
  )
  return (await loadAuth(fixtures, `generated/${name}`)).ids
}

describe('loadAuth', () => {
  it('reads the id kind the way the running app does, for every strategy', async () => {
    // Act
    const kinds = {
      off: await idsFor('false'),
      serial: await idsFor("'serial'"),
      uuid: await idsFor("'uuid'"),
      random: await idsFor("'random'"),
      custom: await idsFor("() => 'id-1'"),
    }

    // Assert
    expect(kinds).toEqual({
      off: 'serial',
      serial: 'serial',
      uuid: 'string',
      random: 'string',
      custom: 'string',
    })
  })
})
