import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FRAMEWORKS } from '../src/init/options'
import { run } from '../src/run'
import { initIo, initProject } from './init-helpers'

async function init(...flags: string[]): Promise<{ auth: string; output: string; root: string }> {
  const root = initProject({}, '.env*\n.dev.vars\n')
  const io = initIo(root)
  const code = await run(['init', '--yes', '--no-install', '--no-skills', ...flags], io)
  if (code !== 0) throw new Error(io.errors.join('\n'))
  const file = flags.includes('next') ? 'lib/auth.ts' : 'auth.ts'
  return { root, auth: readFileSync(join(root, file), 'utf8'), output: io.lines.join('\n') }
}

describe('the generated auth file', () => {
  it.each(FRAMEWORKS.map((choice) => choice.value))(
    'never fixes a port for %s, so any dev server passes the origin check',
    async (framework) => {
      const { auth } = await init('--framework', framework, '--database', 'memory')
      expect(auth).not.toMatch(/localhost:\d/)
    },
  )

  it.each([
    ['sveltekit', "import { env } from '$env/dynamic/private'", 'secret: env.AUTH_SECRET'],
    ['astro', "import { getSecret } from 'astro:env/server'", "secret: getSecret('AUTH_SECRET')"],
  ])('reads settings the way %s offers them', async (framework, source, secret) => {
    const { auth } = await init('--framework', framework, '--database', 'postgres')
    expect(auth).toContain(source)
    expect(auth).toContain(secret)
    expect(auth).not.toContain('process.env')
  })

  it('shares the memory store and database pool between Next.js modules', async () => {
    const memory = await init('--framework', 'next', '--mode', 'quick')
    const pool = await init('--framework', 'next', '--database', 'postgres')
    expect(memory.auth).toContain('shared.authStore ??= open()')
    expect(pool.auth).toContain('shared.authDb ??= open()')
  })

  it.each([
    ['vercel', 'x-vercel-forwarded-for'],
    ['cloudflare', 'cf-connecting-ip'],
    ['fly', 'fly-client-ip'],
    ['proxy', 'x-real-ip'],
  ])('trusts the IP header of --host %s', async (host, header) => {
    const { auth } = await init('--framework', 'next', '--database', 'postgres', '--host', host)
    expect(auth).toContain(`advanced: { ipAddressHeaders: ['${header}'] }`)
  })

  it.each(['resend', 'postmark', 'sendgrid', 'ses', 'smtp'])(
    'sends email with %s',
    async (email) => {
      const { auth, output } = await init(
        '--framework',
        'node',
        '--database',
        'mysql',
        '--email',
        email,
      )
      expect(auth).toContain('sendResetPassword: (email, request) => emails().sendResetPassword')
      expect(auth).toContain('emailVerification: { sendVerificationEmail:')
      expect(output).toContain('EMAIL_FROM')
      expect(output).toContain('@authward/email-templates')
    },
  )
})

describe('the generated Worker', () => {
  it.each(['d1', 'postgres', 'turso'])('counts rate limits durably on %s', async (database) => {
    const { auth } = await init('--framework', 'cloudflare', '--database', database)
    expect(auth).toContain("rateLimit: { storage: 'database' }")
    expect(auth).toContain("ipAddressHeaders: ['cf-connecting-ip']")
  })

  it('opens and closes one PostgreSQL pool per request', async () => {
    const { auth, output } = await init('--framework', 'cloudflare', '--database', 'postgres')
    expect(auth).toContain('context.waitUntil(')
    expect(auth).toContain('pool.end()')
    expect(auth).not.toContain('getAuth')
    expect(output).toContain('nodejs_compat')
    expect(output).toContain('withAuth(c.env, c.executionCtx')
    expect(output).toContain('"new_sqlite_classes": ["AuthwardStore"]')
  })
})

describe('the next steps', () => {
  it('says how each plain Node.js server loads .env', async () => {
    const express = await init('--framework', 'express', '--database', 'memory')
    const nest = await init('--framework', 'nestjs', '--database', 'memory')
    expect(express.output).toContain('node --env-file=.env')
    expect(nest.output).toContain('nest start --watch --env-file .env')
  })

  it('migrates Drizzle with files, and loads the env file Next.js uses', async () => {
    const { output, root } = await init('--framework', 'next', '--database', 'postgres')
    expect(output).toContain('npx drizzle-kit migrate')
    expect(output).not.toContain('drizzle-kit push')
    const config = readFileSync(join(root, 'drizzle.config.ts'), 'utf8')
    expect(config).toContain("process.loadEnvFile('.env.local')")
    expect(config).toContain('tablesFilter')
  })

  it.each(['drizzle', 'prisma'])(
    'asks for a case-sensitive MySQL database with %s',
    async (orm) => {
      const { output } = await init('--framework', 'node', '--database', 'mysql', '--orm', orm)
      expect(output).toContain('COLLATE utf8mb4_bin')
    },
  )

  it('turns on partial indexes for Prisma on SQL Server', async () => {
    const { root } = await init('--framework', 'node', '--database', 'sqlserver')
    expect(readFileSync(join(root, 'prisma/schema.prisma'), 'utf8')).toContain(
      'previewFeatures = ["partialIndexes"]',
    )
  })

  it('installs ui-core with every kit', async () => {
    for (const ui of ['react', 'vue', 'solid', 'svelte', 'angular', 'native']) {
      const { output } = await init('--framework', 'next', '--mode', 'quick', '--ui', ui)
      expect(output).toContain('@authward/ui-core@')
    }
  })

  it('sets up Expo client and guidance for --ui native', async () => {
    const { root, output } = await init('--framework', 'next', '--mode', 'quick', '--ui', 'native')
    const client = readFileSync(join(root, 'lib/auth-client.ts'), 'utf8')
    expect(output).toContain('@authward/expo@')
    expect(client).toContain("from '@authward/expo/react'")
    expect(client).toContain('createExpoClient')
    expect(client).toContain('secureStoreTokens')
    expect(client).toContain('EXPO_PUBLIC_AUTH_URL')
    expect(output).toContain('expo()')
    expect(output).toContain('bearer: true')
  })

  it('keeps emailAndPassword enabled in Worker authOptions with a real email sender', async () => {
    const { auth } = await init(
      '--framework',
      'cloudflare',
      '--database',
      'd1',
      '--email',
      'resend',
    )
    const optionsBlock = auth.slice(
      auth.indexOf('export const authOptions'),
      auth.indexOf('function build'),
    )
    expect(optionsBlock).toContain('emailAndPassword: { enabled: true }')
    expect(auth).toContain('...authOptions.emailAndPassword')
  })
})
