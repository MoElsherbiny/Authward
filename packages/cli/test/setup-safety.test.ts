import { existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { assertSafePath } from '../src/init/safe-write'
import { run } from '../src/run'
import { initIo, initProject } from './init-helpers'

it('checks all destinations before installing or creating any files', async () => {
  const root = initProject()
  writeFileSync(join(root, 'app'), 'existing file')
  const io = initIo(root)
  expect(await run(['init', '--mode', 'quick', '--yes', '--framework', 'next'], io)).toBe(1)
  expect(io.installs).toEqual([])
  expect(existsSync(join(root, 'lib/auth.ts'))).toBe(false)
})

it('leaves a multiply linked environment file alone', async () => {
  const root = initProject()
  const original = join(root, 'shared')
  writeFileSync(original, '# shared')
  linkSync(original, join(root, '.env'))
  expect(
    await run(
      ['init', '--mode', 'quick', '--yes', '--no-install', '--framework', 'node'],
      initIo(root),
    ),
  ).toBe(0)
  expect(readFileSync(original, 'utf8') === '# shared').toBe(true)
})

it('never recreates a reviewed file deleted during install', async () => {
  const root = initProject()
  mkdirSync(join(root, 'src'))
  const file = join(root, 'src/hooks.server.ts')
  writeFileSync(file, "import { logging } from './log'\nexport const handle = logging\n")
  const io = initIo(root, { interactive: true, picks: [true, true] })
  const code = await run(
    [
      'init',
      '--mode',
      'quick',
      '--framework',
      'sveltekit',
      '--ui',
      'none',
      '--features',
      'none',
      '--no-skills',
    ],
    {
      ...io,
      install: async () => {
        if (existsSync(file)) unlinkSync(file)
        return 0
      },
    },
  )
  expect(code).toBe(1)
  expect(existsSync(file)).toBe(false)
  expect(existsSync(join(root, 'src/auth.ts'))).toBe(false)
})

it('keeps server configuration errors out of diagnostics', async () => {
  for (const name of ['Error', 'AuthwardError']) {
    const root = initProject()
    writeFileSync(
      join(root, 'auth.ts'),
      `throw Object.assign(new Error('private-detail'),{name:'${name}'})`,
    )
    const io = initIo(root)
    expect(await run(['doctor', '--production'], io)).toBe(1)
    expect(io.errors.join(' ')).not.toContain('private-detail')
    expect(io.errors.join(' ')).toMatch(/configuration/)
  }
})

it.each(['node', 'cloudflare'])(
  'generates a required HTTPS origin for %s production',
  async (framework) => {
    const root = initProject()
    const io = initIo(root)
    expect(
      await run(
        [
          'init',
          '--yes',
          '--mode',
          'production',
          '--framework',
          framework,
          '--database',
          'postgres',
          '--methods',
          'google',
          '--no-install',
          '--no-skills',
        ],
        io,
      ),
    ).toBe(0)
    const file = readFileSync(join(root, 'auth.ts'), 'utf8')
    expect(file).not.toContain('localhost:3000')
    expect(file).toContain('GOOGLE_CLIENT_SECRET')
    expect(file).toContain('AUTH_URL')
    expect(file).toContain('https:')
    expect(file).toContain('INVALID_OPTIONS')
  },
)

it('rolls back newly generated files on a late failure and preserves intervening user edits', async () => {
  const root = initProject()
  const io = initIo(root)
  const auth = join(root, 'lib/auth.ts')
  const client = join(root, 'lib/auth-client.ts')
  const code = await run(
    ['init', '--mode', 'quick', '--yes', '--no-install', '--framework', 'next'],
    {
      ...io,
      out: (line) => {
        io.out(line)
        if (line === 'Wrote lib/auth-client.ts') {
          writeFileSync(auth, '// user changes')
          throw new Error('interrupted')
        }
      },
    },
  )
  expect(code).toBe(1)
  expect(readFileSync(auth, 'utf8')).toBe('// user changes')
  expect(existsSync(client)).toBe(false)
  expect(existsSync(join(root, 'app/api/auth/[...all]/route.ts'))).toBe(false)
})

it('handles relative cwd and mixed path separators in assertSafePath without looping', () => {
  const root = initProject()
  const mixed = join(root, 'nested', 'file.ts').replaceAll('\\', '/')
  expect(() => assertSafePath('.', 'auth.ts')).not.toThrow()
  expect(() => assertSafePath(root, mixed)).not.toThrow()
  expect(() => assertSafePath('.', '../outside.ts')).toThrow(/outside your project/)
})
