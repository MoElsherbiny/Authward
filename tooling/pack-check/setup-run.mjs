// Runs inside a generated app: serves its auth file and walks through the sign-in flow.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const [database, config] = process.argv.slice(2)

// Modules that only exist inside a framework's bundler, as its dev server would fill them.
const VIRTUAL = {
  '$env/dynamic/private': 'export const env = process.env',
  '$app/environment': 'export const dev = true; export const building = false',
  'astro:env/server': 'export const getSecret = (name) => process.env[name]',
}

registerHooks({
  resolve(specifier, context, next) {
    if (VIRTUAL[specifier])
      return {
        url: `data:text/javascript,${encodeURIComponent(VIRTUAL[specifier])}`,
        shortCircuit: true,
      }
    // Bundlers find `./name` without its ending. Node.js doesn't.
    const own = context.parentURL?.includes('node_modules') === false
    if (own && /^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier))
      return next(`${specifier}.ts`, context)
    return next(specifier, context)
  },
})

/** D1's binding, backed by SQLite, with only the calls the drivers make. */
async function d1Binding() {
  const { default: Database } = await import('better-sqlite3')
  const db = new Database(process.env.SMOKE_FILE)
  const statement = (sql, values = []) => {
    const prepared = db.prepare(sql)
    const rows = () => (prepared.reader ? prepared.all(...values) : [])
    const all = async () => {
      if (prepared.reader) return { results: rows(), success: true, meta: { changes: 0 } }
      const { changes, lastInsertRowid } = prepared.run(...values)
      return { results: [], success: true, meta: { changes, last_row_id: Number(lastInsertRowid) } }
    }
    return {
      bind: (...next) => statement(sql, next),
      all,
      run: all,
      raw: async () => (prepared.reader ? prepared.raw().all(...values) : (await all()).results),
    }
  }
  return { prepare: (sql) => statement(sql) }
}

const links = []
const print = console.info
console.info = (line) => {
  links.push(/https?:\S+/.exec(line)?.[0])
  if (process.env.SMOKE_DEBUG) print(line)
}

const pending = []
const app = await import(pathToFileURL(config).href)
const env = {
  AUTH_SECRET: process.env.AUTH_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  ...(database === 'd1' ? { DB: await d1Binding() } : {}),
}
const context = { waitUntil: (work) => pending.push(work) }
function handle(request) {
  if (app.withAuth) return app.withAuth(env, context, (auth) => auth.handler(request))
  return (app.auth ?? app.getAuth(env)).handler(request)
}

const { toNodeHandler } = await import('@authward/node')
const server = createServer(toNodeHandler({ handler: handle }))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://localhost:${server.address().port}`

async function call(path, body, cookie = '') {
  const response = await fetch(new URL(path, `${origin}/api/auth/`), {
    // An IP turns the rate limits on, so their storage is exercised too.
    headers: {
      origin,
      cookie,
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.7',
      'x-vercel-forwarded-for': '203.0.113.7',
    },
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  assert.ok(
    response.status < 400,
    `${path} answered ${response.status}: ${await response.clone().text()}`,
  )
  return response
}

const credentials = { email: 'demo@example.test', password: crypto.randomUUID() }
const cookiesOf = (response) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
const signUp = await call('sign-up/email', { ...credentials, name: 'Demo' })
// The same browser opens the link. Without its cookie, the link would ask to confirm first.
if (links[0]) await call(links[0], undefined, cookiesOf(signUp))
const signIn = await call('sign-in/email', credentials)
const cookie = cookiesOf(signIn)
const session = await (await call('get-session', undefined, cookie)).json()
assert.equal(session?.user?.email, credentials.email)
await call('sign-out', {}, cookie)
assert.equal(await (await call('get-session', undefined, cookie)).json(), null)
// A Worker's pools must close, or every request would leave connections behind.
await Promise.all(pending)
if (app.withAuth) assert.ok(pending.length >= 5)
process.exit(0)
