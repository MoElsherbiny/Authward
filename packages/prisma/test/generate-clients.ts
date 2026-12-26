import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { suiteTables } from '@authward/test-utils'
import { generatePrismaSchema } from '../src/prisma-schema'
import { PRISMA_6 } from './prisma-version'

const require = createRequire(import.meta.url)

function prismaCliPath(): string {
  const pkgPath = require.resolve('prisma/package.json')
  const pkg = require(pkgPath) as { bin: string | Record<string, string> }
  const bin = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin.prisma ?? 'build/index.js')
  return join(dirname(pkgPath), bin)
}

const GENERATOR = PRISMA_6
  ? 'provider = "prisma-client-js"'
  : 'provider = "prisma-client"\n  moduleFormat = "esm"'

const header = (name: string, provider: string): string => `generator client {
  ${GENERATOR}
  output = "../${name}"
}

datasource db {
  provider = "${provider}"
  ${PRISMA_6 ? 'url = env("DATABASE_URL")' : ''}
}
`

/** One client per id kind and database: `string` is PostgreSQL, `sqlite-string` is SQLite. */
const CLIENTS = [
  ['string', 'postgresql', 'string'],
  ['serial', 'postgresql', 'serial'],
  ['sqlite-string', 'sqlite', 'string'],
  ['sqlite-serial', 'sqlite', 'serial'],
] as const

function prisma(args: readonly string[], url = ''): void {
  execFileSync(process.execPath, [prismaCliPath(), ...args], {
    stdio: 'pipe',
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1', DATABASE_URL: url },
  })
}

/** Has Prisma 6 make the tables, since its engine reads dates by the types it declares itself. */
export function pushSchema(name: string, url: string): void {
  const schema = join(import.meta.dirname, 'generated', 'schemas', `${name}.prisma`)
  prisma(['db', 'push', '--schema', schema, '--skip-generate'], url)
}

/** Writes the Prisma clients for the suite's tables before the tests run. */
export default function setup(): void {
  const root = join(import.meta.dirname, 'generated')
  rmSync(join(root, 'databases'), { recursive: true, force: true })
  mkdirSync(join(root, 'schemas'), { recursive: true })
  for (const [name, provider, ids] of CLIENTS) {
    rmSync(join(root, name), { recursive: true, force: true })
    const schema = join(root, 'schemas', `${name}.prisma`)
    writeFileSync(
      schema,
      `${header(name, provider)}\n${generatePrismaSchema(suiteTables, { provider, ids })}`,
    )
    prisma(['generate', '--schema', schema])
  }
}
