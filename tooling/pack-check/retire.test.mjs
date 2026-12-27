import { describe, expect, it } from 'vitest'
import { retireCommands, runUntilFailure } from '../release/retire.mjs'

const koa = { name: '@authward/koa' }
const jwt = { name: '@authward/jwt' }
const reserved = { name: 'authward', reservationOnly: true }

/** What npm says about a package with both placeholders. */
function onNpm({ latest = '1.0.1', deprecated = false, tag = true } = {}) {
  const placeholder = deprecated ? { deprecated: 'Empty placeholder.' } : {}
  return {
    'dist-tags': { latest, ...(tag ? { bootstrap: '0.0.0-bootstrap.0' } : {}) },
    versions: { '0.0.0-stage': placeholder, '0.0.0-bootstrap.0': placeholder, [latest]: {} },
  }
}

describe('retireCommands', () => {
  it('deprecates both placeholders of every package at once, then drops the tags', () => {
    const commands = retireCommands([koa, jwt], () => onNpm())
    expect(commands.map((args) => args.slice(0, 3))).toEqual([
      ['deprecate', '@authward/koa@0.0.0-0 - 0.0.0', expect.stringContaining('koa@latest')],
      ['deprecate', '@authward/jwt@0.0.0-0 - 0.0.0', expect.stringContaining('jwt@latest')],
      ['dist-tag', 'rm', '@authward/koa'],
      ['dist-tag', 'rm', '@authward/jwt'],
    ])
  })

  it('leaves out what is done already', () => {
    expect(retireCommands([koa], () => onNpm({ deprecated: true, tag: false }))).toEqual([])
    expect(retireCommands([koa], () => onNpm({ deprecated: true }))).toEqual([
      ['dist-tag', 'rm', '@authward/koa', 'bootstrap'],
    ])
  })

  it('leaves a package alone until its first real release', () => {
    expect(retireCommands([koa], () => onNpm({ latest: '0.0.0-bootstrap.0' }))).toEqual([])
    expect(retireCommands([koa], () => undefined)).toEqual([])
  })

  it('points the reserved name at the CLI and keeps its only tag', () => {
    const commands = retireCommands([reserved], () => onNpm({ latest: '0.0.0-bootstrap.0' }))
    expect(commands).toEqual([
      ['deprecate', 'authward@0.0.0-0 - 0.0.0', expect.stringContaining('@authward/cli')],
    ])
  })

  it('passes no character that the Windows shell would act on', () => {
    for (const args of retireCommands([koa, reserved], () => onNpm()))
      expect(args.join(' ')).not.toMatch(/[&|<>^%!"]/)
  })
})

describe('runUntilFailure', () => {
  it('stops at the first command that fails', () => {
    const ran = []
    const run = (args) => {
      ran.push(args[0])
      return args[0] !== 'b'
    }
    expect(runUntilFailure([['a'], ['b'], ['c']], run)).toBe(1)
    expect(ran).toEqual(['a', 'b'])
    expect(runUntilFailure([['a']], run)).toBe(1)
    expect(runUntilFailure([], run)).toBe(0)
  })
})
