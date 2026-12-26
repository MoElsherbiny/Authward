import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { cliVersion, isNewer } from '../src/version'
import { fakeIo, tempDir } from './helpers'

const VERSION = cliVersion()

function project(manifest: object, answer = true, code = 0) {
  const cwd = tempDir()
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest))
  writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')
  const ran: string[] = []
  const io = {
    ...fakeIo(answer),
    cwd,
    install: async (manager: string, args: readonly string[]) => {
      ran.push([manager, ...args].join(' '))
      return code
    },
  }
  return { io, ran }
}

const APP = {
  dependencies: {
    '@authward/core': '^0.0.0-alpha.1',
    '@authward/next': '^0.0.0-alpha.1',
    next: '16.0.0',
  },
  devDependencies: { '@authward/cli': '^0.0.0-alpha.1', '@authward/memory': 'workspace:*' },
}

describe('authward upgrade', () => {
  it('moves every Authward package to one version and leaves the others alone', async () => {
    const { io, ran } = project(APP)

    const code = await run(['upgrade'], io)

    expect(code).toBe(0)
    expect(ran).toEqual([
      `pnpm add @authward/core@${VERSION} @authward/next@${VERSION}`,
      `pnpm add -D @authward/cli@${VERSION}`,
    ])
  })

  it('only shows the commands with --preview, and changes nothing after a no', async () => {
    const preview = project(APP)
    const refused = project(APP, false)

    expect(await run(['upgrade', '--preview'], preview.io)).toBe(0)
    expect(await run(['upgrade'], refused.io)).toBe(1)

    expect(preview.io.lines.join('\n')).toContain('Would run: pnpm add @authward/core@')
    expect([...preview.ran, ...refused.ran]).toEqual([])
  })

  it('refuses to go back to an older version', async () => {
    const { io, ran } = project({ dependencies: { '@authward/core': '^999.0.0' } })

    expect(await run(['upgrade', '--yes'], io)).toBe(1)

    expect(io.errors.join()).toContain('newer than this CLI')
    expect(ran).toEqual([])
  })

  it('says so when there is nothing to upgrade or the install fails', async () => {
    const empty = project({ dependencies: { next: '16.0.0' } })
    const failing = project(APP, true, 1)

    expect(await run(['upgrade'], empty.io)).toBe(1)
    expect(await run(['upgrade'], failing.io)).toBe(1)

    expect(empty.io.errors.join()).toContain('no @authward packages')
    expect(failing.io.errors.join()).toContain('Run it yourself: pnpm add')
    expect(failing.ran).toHaveLength(1)
  })

  it('reports when every Authward package is already at this CLI version', async () => {
    const { io, ran } = project({
      dependencies: { '@authward/core': `^${VERSION}`, '@authward/next': VERSION },
      devDependencies: { '@authward/cli': VERSION },
    })

    const code = await run(['upgrade', '--yes'], io)

    expect(code).toBe(0)
    expect(ran).toEqual([])
    expect(io.lines.join('\n')).toContain('already at')
    expect(io.lines.join('\n')).toContain('npx @authward/cli@latest upgrade')
  })

  it('respects --pm to override the detected package manager', async () => {
    const { io, ran } = project(APP)

    const code = await run(['upgrade', '--yes', '--pm', 'npm'], io)

    expect(code).toBe(0)
    expect(ran[0]).toBe(`npm install @authward/core@${VERSION} @authward/next@${VERSION}`)
    expect(ran[1]).toBe(`npm install -D @authward/cli@${VERSION}`)
  })
})

it.each([
  ['^1.2.0', '1.1.9', true],
  ['1.2.0', '1.2.0', false],
  ['~1.9.9', '2.0.0', false],
  ['1.0.0', '1.0.0-rc.1', true],
  ['1.0.0-rc.2', '1.0.0-rc.1', true],
  ['1.0.0-rc.1', '1.0.0', false],
  ['latest', '1.0.0', false],
])('compares %s with %s', (range, than, newer) => {
  expect(isNewer(range, than)).toBe(newer)
})
