import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run'
import { initIo, initProject } from './init-helpers'

const INIT = ['init', '--yes', '--no-install', '--no-skills']

/** Runs init in a project with these dependencies and files. Returns its folder and output. */
async function init(
  flags: string[],
  dependencies: Record<string, string> = {},
  files: Record<string, string> = {},
): Promise<{ code: number; output: string; read: (path: string) => string; root: string }> {
  const root = initProject({ dependencies }, '.env*\n.dev.vars\n')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const io = initIo(root)
  const code = await run([...INIT, ...flags], io)
  return {
    code,
    root,
    output: io.lines.join('\n'),
    read: (path) => readFileSync(join(root, path), 'utf8'),
  }
}

describe('what init learns from the project', () => {
  it.each([
    [{ express: '^5.0.0', prisma: '^7.0.0' }, 'prismaAdapter(prisma)'],
    [{ express: '^5.0.0', kysely: '^0.29.0' }, "kyselyAdapter(db, { type: 'postgres' })"],
    [{ express: '^5.0.0', 'drizzle-orm': '^0.45.0' }, "drizzleAdapter(db, { provider: 'pg' })"],
  ])('uses the ORM of %j instead of adding Drizzle', async (dependencies, adapter) => {
    const { read } = await init(['--database', 'postgres'], dependencies)
    expect(read('auth.ts')).toContain(adapter)
  })

  it('reaches Turso through libSQL, not a local SQLite driver', async () => {
    const { read, output } = await init([], { hono: '^5.0.0', '@libsql/client': '^0.17.0' })
    expect(read('auth.ts')).toContain("from 'drizzle-orm/libsql'")
    expect(read('drizzle.config.ts')).toContain("dialect: 'turso'")
    expect(output).toContain('DATABASE_AUTH_TOKEN')
    expect(output).not.toContain('better-sqlite3')
  })

  it('takes the database and the client folder from an existing Prisma schema', async () => {
    const schema =
      'generator client {\n  provider = "prisma-client"\n  output = "../src/db/client"\n}\ndatasource db {\n  provider = "mysql"\n}\n'
    const { read, output } = await init(
      [],
      { express: '5', prisma: '7' },
      { 'prisma/schema.prisma': schema },
    )
    expect(read('auth.ts')).toContain("import { PrismaClient } from './src/db/client/client.ts'")
    expect(read('auth.ts')).toContain('new PrismaMariaDb(url)')
    expect(read('prisma/schema.prisma')).toBe(schema)
    expect(output).toContain('generate --provider mysql --output prisma/auth.prisma')
  })

  it('leaves the driver adapter out for Prisma 6', async () => {
    const { read, root } = await init(['--database', 'postgres'], {
      express: '5',
      prisma: '^6.2.0',
    })
    expect(read('auth.ts')).toContain('new PrismaClient()')
    expect(existsSync(join(root, 'prisma.config.ts'))).toBe(false)
  })

  it.each([
    ['^4.21.0', "'/api/auth/*'"],
    ['^5.1.0', "'/api/auth/*splat'"],
  ])('prints the wildcard of Express %s', async (version, path) => {
    const { output } = await init(['--database', 'memory'], { express: version })
    expect(output).toContain(`app.all(${path}, toNodeHandler(auth))`)
  })

  it('writes the auth schema beside the one an existing Drizzle config lists', async () => {
    const config = "export default { dialect: 'postgresql', schema: './src/db/schema.ts' }\n"
    const { read, output } = await init(
      [],
      { express: '5', 'drizzle-orm': '0.45.4' },
      { 'drizzle.config.ts': config, 'src/db/schema.ts': '' },
    )
    expect(read('drizzle.config.ts')).toBe(config)
    expect(output).toContain('npx @authward/cli generate --output src/db/auth-schema.ts')
    expect(output).toContain("Add './src/db/auth-schema.ts' to `schema` in your drizzle.config.ts")
  })
})

describe('where init writes for Next.js', () => {
  it.each([
    ['app/page.tsx', 'app'],
    ['src/app/page.tsx', 'src/app'],
  ])('puts the route next to %s', async (page, folder) => {
    const files = { [page]: '', 'src/components/x.tsx': '' }
    const { root } = await init(['--framework', 'next', '--mode', 'quick'], {}, files)
    expect(existsSync(join(root, folder, 'api/auth/[...all]/route.ts'))).toBe(true)
  })

  it('says that a Pages Router project gets an App Router route', async () => {
    const files = { 'pages/index.tsx': '' }
    const { output } = await init(['--framework', 'next', '--mode', 'quick'], {}, files)
    expect(output).toContain('only the Pages Router')
  })
})
