import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../src/run'
import { initIo, initProject } from './init-helpers'

it('requires separate approval for a recognized SvelteKit hook', async () => {
  const root = initProject()
  mkdirSync(join(root, 'src'))
  const file = join(root, 'src/hooks.server.ts')
  const original =
    'import { requestLogger } from "./logging"\nexport const handle = requestLogger\n'
  writeFileSync(file, original)
  const args = [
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
    '--no-install',
  ]
  const io = initIo(root, { interactive: true, picks: [true, true] })
  expect(await run(args, io)).toBe(0)
  expect(readFileSync(file, 'utf8')).toContain(
    'sequence(requestLogger, authHandle(auth, { building }))',
  )
  expect(io.questions).toHaveLength(2)
  expect(io.lines.join(' ')).toContain('+ export const handle')
})
const targets = [
  'next',
  'node',
  'cloudflare',
  'express',
  'fastify',
  'nestjs',
  'hono',
  'koa',
  'elysia',
  'adonisjs',
  'sveltekit',
  'astro',
  'nuxt',
  'qwik',
  'solid-start',
  'tanstack-start',
  'react-router',
]
const scripted = ['init', '--yes', '--no-install', '--no-skills']
it.each(targets)('previews %s across all setup paths without effects', async (framework) => {
  for (const mode of ['quick', 'production', 'custom']) {
    const io = initIo(initProject(), { interactive: true })
    const args = ['init', '--yes', '--preview', '--mode', mode, '--framework', framework]
    if (mode !== 'quick') args.push('--database', 'postgres')
    expect(await run(args, io)).toBe(0)
    expect(io.questions).toEqual([])
    expect(io.installs).toEqual([])
    expect(existsSync(join(io.cwd, '.env'))).toBe(false)
    expect(io.lines.join(' ')).toContain('auth.ts')
  }
})
it('blocks an ephemeral production setup and conflicting choices', async () => {
  for (const args of [
    ['--mode', 'production', '--database', 'memory'],
    ['--mode', 'quick', '--database', 'postgres'],
    ['--features', 'unknown', '--database', 'memory'],
  ]) {
    const io = initIo(initProject())
    expect(await run([...scripted, '--framework', 'node', ...args], io)).toBe(1)
    expect(existsSync(join(io.cwd, 'auth.ts'))).toBe(false)
  }
})
it('generates independent choices in custom setup', async () => {
  const io = initIo(initProject({ dependencies: { koa: '*' } }))
  expect(
    await run(
      [...scripted, '--mode', 'custom', '--features', 'audit,passkey', '--database', 'memory'],
      io,
    ),
  ).toBe(0)
  const src = readFileSync(join(io.cwd, 'auth.ts'), 'utf8')
  expect(src).toContain('https://authward.buildwithsherbo.com/docs')
  expect(src).toContain('auditLog()')
  expect(src).toContain('passkey(')
  expect(src).not.toContain('twoFactor')
  expect(io.lines.join(' ')).toContain('@authward/koa')
})
it('keeps existing code under --yes even when a hook is recognized', async () => {
  const io = initIo(initProject({ dependencies: { '@sveltejs/kit': '*' } }))
  mkdirSync(join(io.cwd, 'src'))
  const file = join(io.cwd, 'src/hooks.server.ts')
  const original = "import { existingHook } from './hook'\nexport const handle = existingHook\n"
  writeFileSync(file, original)
  expect(await run([...scripted, '--mode', 'quick'], io)).toBe(0)
  expect(io.lines.join(' ')).toContain(
    'https://authward.buildwithsherbo.com/docs/integrations/sveltekit',
  )
  expect(readFileSync(file, 'utf8')).toBe(original)
})

it('generates only the selected social sign-in methods', async () => {
  const io = initIo(initProject())
  const code = await run(
    [
      ...scripted,
      '--framework',
      'node',
      '--database',
      'memory',
      '--methods',
      'google,github',
      '--features',
      'audit',
    ],
    io,
  )
  expect(code).toBe(0)
  const source = readFileSync(join(io.cwd, 'auth.ts'), 'utf8')
  expect(source).toContain('google({')
  expect(source).toContain('github({')
  expect(source).not.toContain('emailAndPassword')
  expect(source).toContain('GOOGLE_CLIENT_SECRET')
})
it('rechecks a reviewed hook after dependency installation', async () => {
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
        writeFileSync(file, '// user edit')
        return 0
      },
    },
  )
  expect(code).toBe(1)
  expect(readFileSync(file, 'utf8')).toBe('// user edit')
  expect(existsSync(join(root, 'src/auth.ts'))).toBe(false)
  expect(existsSync(join(root, '.env'))).toBe(false)
})
it.each(['astro', 'qwik', 'sveltekit', 'nuxt', 'react-router', 'tanstack-start', 'solid-start'])(
  'writes a route for %s',
  async (framework) => {
    const io = initIo(initProject())
    expect(await run([...scripted, '--framework', framework, '--mode', 'quick'], io)).toBe(0)
    expect(io.lines.join(' ')).toMatch(/(routes|pages|server\/api|hooks.server)/)
  },
)

it('reports preserved files and manual steps during a read-only preview', async () => {
  const io = initIo(initProject())
  writeFileSync(join(io.cwd, 'auth.ts'), '// locally managed')
  expect(await run(['init', '--preview', '--mode', 'quick', '--framework', 'koa'], io)).toBe(0)
  expect(io.lines.join(' ')).toContain('Keep auth.ts')
  expect(io.lines.join(' ')).toContain('authMiddleware')
  expect(readFileSync(join(io.cwd, 'auth.ts'), 'utf8')).toBe('// locally managed')
})

it('does not run install or write a hook when a reviewer cancels', async () => {
  const cwd = initProject()
  mkdirSync(join(cwd, 'src'))
  const file = join(cwd, 'src/hooks.server.ts')
  const text = "import { trace } from './trace'\nexport const handle = trace\n"
  writeFileSync(file, text)
  const io = initIo(cwd, { interactive: true, picks: [undefined] })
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
    io,
  )
  expect(code).toBe(1)
  expect(io.installs).toEqual([])
  expect(readFileSync(file, 'utf8')).toBe(text)
  expect(existsSync(join(cwd, 'src/auth.ts'))).toBe(false)
})
