import { describe, expect, it } from 'vitest'
import { retireCommands } from '../release/retire.mjs'

const released = { name: '@authward/koa' }
const reserved = { name: 'authward', reservationOnly: true }

describe('retireCommands', () => {
  it('deprecates both placeholders of a released package and drops their tag', () => {
    expect(retireCommands([released], () => '1.0.1')).toEqual([
      ['deprecate', '@authward/koa@0.0.0-stage', expect.stringContaining('@authward/koa@latest')],
      [
        'deprecate',
        '@authward/koa@0.0.0-bootstrap.0',
        expect.stringContaining('@authward/koa@latest'),
      ],
      ['dist-tag', 'rm', '@authward/koa', 'bootstrap'],
    ])
  })

  it('leaves a package alone until its first real release', () => {
    expect(retireCommands([released], () => '0.0.0-bootstrap.0')).toEqual([])
    expect(retireCommands([released], () => undefined)).toEqual([])
  })

  it('points the reserved name at the CLI and keeps its only tag', () => {
    const commands = retireCommands([reserved], () => '0.0.0-bootstrap.0')
    expect(commands.map(([command]) => command)).toEqual(['deprecate', 'deprecate'])
    expect(commands[0]?.[2]).toContain('@authward/cli')
  })

  it('passes no character that the Windows shell would act on', () => {
    for (const args of retireCommands([released, reserved], () => '1.0.1'))
      expect(args.join(' ')).not.toMatch(/[&|<>^%!"]/)
  })
})
