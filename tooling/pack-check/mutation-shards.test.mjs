import { describe, expect, it } from 'vitest'
import { scoreOf, shardOf } from '../ci/mutation-shards.mjs'

const files = [
  { path: 'src/a.ts', weight: 90 },
  { path: 'src/b.ts', weight: 50 },
  { path: 'src/c.ts', weight: 40 },
  { path: 'src/d.ts', weight: 10 },
]
const report = (...statuses) => ({
  files: { 'src/a.ts': { mutants: statuses.map((status) => ({ status })) } },
})

describe('shardOf', () => {
  it('puts every file in exactly one shard', () => {
    const shards = [0, 1, 2].map((index) => shardOf(files, index, 3))
    expect(shards.flat().sort()).toEqual(files.map(({ path }) => path))
  })

  it('evens out the weight, whatever order the files are listed in', () => {
    expect(shardOf(files, 0, 2)).toEqual(['src/a.ts', 'src/d.ts'])
    expect(shardOf(files, 1, 2)).toEqual(['src/b.ts', 'src/c.ts'])
    expect(shardOf(files.toReversed(), 0, 2)).toEqual(['src/a.ts', 'src/d.ts'])
  })
})

describe('scoreOf', () => {
  it('counts uncovered mutants as missed and leaves out ignored and invalid ones', () => {
    const reports = [
      report('Killed', 'Timeout', 'Survived', 'Ignored'),
      report('Killed', 'NoCoverage', 'CompileError', 'RuntimeError'),
    ]
    expect(scoreOf(reports)).toEqual({ detected: 3, valid: 5, score: 60 })
  })

  it('refuses mutants that were never tested, and an empty result', () => {
    expect(() => scoreOf([report('Killed', 'Pending')])).toThrow('Pending')
    expect(() => scoreOf([report()])).toThrow('No mutants')
  })
})
