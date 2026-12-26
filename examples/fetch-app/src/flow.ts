// Walks through a whole account's life on the runtime that runs this file, and exits with 1
// when a step goes wrong. CI runs it on Bun and Deno, and it works on Node.js too:
//   bun src/flow.ts
//   deno run --allow-net --allow-env --allow-read --allow-write src/flow.ts
//   node src/flow.ts
// Everything is real: the app over HTTP, the scrypt password hasher and a SQLite file.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { coreSchema, toTables } from '@authward/core'
import { getMigrations, kyselyAdapter } from '@authward/kysely'
import { Kysely, SqliteDialect } from 'kysely'
import { createApp } from './app.ts'
import { type Server, serve } from './serve.ts'
import { openSqlite } from './sqlite.ts'

const folder = mkdtempSync(join(tmpdir(), 'authward-flow-'))
const file = join(folder, 'auth.db')
const credentials = { email: 'ada@example.com', password: crypto.randomUUID() }
const secret = crypto.randomUUID() + crypto.randomUUID()

interface User {
  readonly email: string
}
interface Tables {
  readonly account: { readonly passwordHash: string | null }
}

const openDatabase = async (): Promise<Kysely<Tables>> =>
  new Kysely<Tables>({ dialect: new SqliteDialect({ database: await openSqlite(file) }) })

/** Creates the tables, and checks that a second run finds nothing left to do. */
async function migrate(db: Kysely<Tables>): Promise<void> {
  const settings = { type: 'sqlite', tables: toTables(coreSchema) } as const
  const plan = await getMigrations(db, settings)
  assert.ok(plan.compile().length > 0, 'the first migration should create tables')
  await plan.run()
  assert.deepEqual((await getMigrations(db, settings)).compile(), [])
}

const start = (db: Kysely<Tables>): Promise<Server> =>
  serve((port) =>
    createApp({ port, secret, database: kyselyAdapter(db as never, { type: 'sqlite' }) }),
  )

function client({ port }: Server) {
  const origin = `http://localhost:${port}`
  return async (path: string, body?: object, cookie = '') => {
    const response = await fetch(`${origin}/api/auth/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { origin, cookie, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const cookies = response.headers.getSetCookie().map((line) => line.split(';')[0])
    const data = (await response.json()) as { user?: User; code?: string } | null
    return { status: response.status, data, cookie: cookies.join('; ') }
  }
}

async function firstVisit(db: Kysely<Tables>, server: Server): Promise<void> {
  const call = client(server)
  const signUp = await call('sign-up/email', { ...credentials, name: 'Ada' })
  assert.equal(signUp.status, 200, 'sign-up')
  const stored = await db.selectFrom('account').select('passwordHash').executeTakeFirstOrThrow()
  assert.match(stored.passwordHash ?? '', /^\$scrypt\$/, 'the password is stored as a scrypt hash')

  const session = await call('get-session', undefined, signUp.cookie)
  assert.equal(session.data?.user?.email, credentials.email, 'get-session after sign-up')
  assert.equal((await call('sign-out', {}, signUp.cookie)).status, 200, 'sign-out')
  const ended = await call('get-session', undefined, signUp.cookie)
  assert.equal(ended.data, null, 'the old cookie stops working after sign-out')
}

async function secondVisit(server: Server): Promise<void> {
  const call = client(server)
  const wrong = await call('sign-in/email', { ...credentials, password: 'not the password' })
  assert.equal(wrong.status, 401, 'a wrong password is refused')
  assert.equal(wrong.cookie, '', 'a wrong password sets no cookie')
  const signIn = await call('sign-in/email', credentials)
  assert.equal(signIn.status, 200, 'sign-in')
  const session = await call('get-session', undefined, signIn.cookie)
  assert.equal(session.data?.user?.email, credentials.email, 'get-session after sign-in')
}

/** Opens the database file, runs one part of the flow against a server on it, and closes both. */
async function visit(steps: (db: Kysely<Tables>, server: Server) => Promise<void>): Promise<void> {
  const db = await openDatabase()
  try {
    const server = await start(db)
    await steps(db, server).finally(() => server.stop())
  } finally {
    await db.destroy()
  }
}

try {
  await openDatabase().then((db) => migrate(db).finally(() => db.destroy()))
  await visit(firstVisit)
  // A new connection and server, so the account has to come from the file.
  await visit((_db, server) => secondVisit(server))
  console.log('Sign-up, session, sign-out, wrong password and sign-in work on this runtime.')
} finally {
  rmSync(folder, { recursive: true, force: true })
}
