import { spawn } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { authwardImports, findInstalled, linkInto, plannedPackages, storeDir } from './layout.mjs'
import { CASES } from './setup-cases.mjs'
import { mountFile, SHIMS, screenFile } from './setup-files.mjs'
import { startPostgres } from './setup-postgres.mjs'

const require = createRequire(import.meta.url)
const RUNNER = 'setup-run.mjs'
const SECRET = /[\w-]{43}/g

/** The folder of a package this tool depends on, even when its package.json isn't exported. */
function packageDir(name) {
  const found = findInstalled(name, import.meta.dirname)
  if (!found) throw new Error(`${name} is not installed. Run pnpm install.`)
  return found
}

/** Puts the third-party packages above every generated app, and the runner in its own. */
function linkPackages(root) {
  const { devDependencies } = require('./package.json')
  for (const name of [...Object.keys(devDependencies), '@types/node'])
    linkInto(join(root, 'apps'), name, packageDir(name))
  const harness = join(root, 'harness')
  mkdirSync(harness)
  copyFileSync(join(import.meta.dirname, RUNNER), join(harness, RUNNER))
  linkInto(harness, '@authward/node', storeDir(root, '@authward/node'))
  linkInto(harness, 'better-sqlite3', packageDir('better-sqlite3'))
}

/** Runs one Node.js script. Rejects with its output, minus secrets, when it fails. */
function node(what, args, cwd, env = {}) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, NODE_NO_WARNINGS: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1', ...env },
      timeout: 60_000,
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => {
        output += chunk
      })
    child.on('close', (code) => {
      if (code === 0) done(output)
      else
        fail(
          new Error(
            `${what} failed (exit ${code}).\n${output.slice(-1500).replace(SECRET, '***')}`,
          ),
        )
    })
  })
}

// Prisma downloads its engine on first use, and two downloads at once fail on Windows.
let prismaQueue = Promise.resolve()
function prismaGenerate(test, cwd, env) {
  const cli = join(packageDir('prisma'), 'build/index.js')
  const run = prismaQueue.then(() =>
    node(`${test.name}: prisma generate`, [cli, 'generate'], cwd, env),
  )
  prismaQueue = run.catch(() => {})
  return run
}

const isWorker = (test) => test.framework === 'cloudflare'

/** Writes the tables the way the printed steps say, with this case's own ORM tools. */
async function createTables(test, cwd, cli, env) {
  const generate = (...args) =>
    node(`${test.name}: generate`, [cli, 'generate', '--yes', ...args], cwd, env)
  const provider = { postgres: 'pg', d1: 'sqlite', sqlserver: 'sqlserver' }[test.database]
  if (test.orm === 'drizzle') {
    await generate(
      ...(isWorker(test) ? ['--adapter', 'drizzle', '--provider', provider ?? 'sqlite'] : []),
    )
    if (!test.run) return
    const kit = join(packageDir('drizzle-kit'), 'bin.cjs')
    await node(`${test.name}: drizzle-kit generate`, [kit, 'generate'], cwd, env)
    // Wrangler applies D1 migrations, so the runner reads the SQL itself.
    if (test.database === 'd1' || isWorker(test)) return
    await node(`${test.name}: drizzle-kit migrate`, [kit, 'migrate'], cwd, env)
    return
  }
  if (test.orm === 'prisma') {
    await generate('--output', 'prisma/auth.prisma')
    await prismaGenerate(test, cwd, env)
    return
  }
  if (test.orm === 'kysely' && test.run && !isWorker(test))
    await node(`${test.name}: migrate`, [cli, 'migrate', '--yes'], cwd, env)
}

/** Fails when the app's files, or its kit's README, import a package `init` doesn't install. */
function checkImports(test, cwd, planned) {
  const sources = readdirSync(cwd, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[jt]sx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.includes('node_modules'))
  if (test.ui) sources.push(join(cwd, 'node_modules', `@authward/${test.ui}-ui`, 'README.md'))
  const used = authwardImports(sources.map((path) => readFileSync(path, 'utf8')))
  const missing = used.filter((name) => !planned.includes(name))
  if (missing.length > 0)
    throw new Error(`${test.name}: imports ${missing.join(', ')}, which init doesn't install.`)
}

async function checkCase(test, root, postgres) {
  const cwd = join(root, 'apps', test.name)
  mkdirSync(cwd, { recursive: true })
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  writeFileSync(join(cwd, '.gitignore'), '.env*\n.dev.vars\n')
  const packed = join(storeDir(root, '@authward/cli'), 'dist/bin.js')
  const init = ['init', '--yes', '--framework', test.framework, '--no-install', '--no-skills']
  const output = await node(`${test.name}: init`, [packed, ...init, ...test.flags], cwd)
  // The app gets the Authward packages of its install plan and no others.
  const planned = plannedPackages(output)
  for (const name of planned) linkInto(cwd, name, storeDir(root, name))
  const cli = join(cwd, 'node_modules/@authward/cli/dist/bin.js')
  const mount = mountFile(test.framework, output)
  if (mount) writeFileSync(join(cwd, 'server.ts'), mount)
  if (test.ui) writeFileSync(join(cwd, 'screen.ts'), screenFile(test.ui))
  if (test.ui === 'react')
    await node(`${test.name}: ui add`, [cli, 'ui', 'add', '--yes', 'sign-in', 'sign-up'], cwd)
  checkImports(test, cwd, planned)

  // Only what `init` wrote and the printed steps ask for: no variable is set by hand.
  const envFile = { next: '.env.local', cloudflare: '.dev.vars' }[test.framework] ?? '.env'
  const file = `${test.name}.db`
  try {
    const url = {
      postgres: test.run ? await postgres.database(test.name) : 'postgres://localhost/app',
      mysql: 'mysql://localhost/app',
      sqlserver: 'sqlserver://localhost;database=app',
      mongodb: 'mongodb://localhost/app',
      sqlite: test.orm === 'prisma' ? `file:./${file}` : file,
      turso: `file:${file}`,
    }[test.database]
    if (url) appendFileSync(join(cwd, envFile), `DATABASE_URL=${url}\n`)
    await createTables(test, cwd, cli, {})
    if (!test.run) return
    const needsSql = test.orm && (test.orm === 'prisma' || isWorker(test))
    if (needsSql) await applySql(test, cwd, cli, postgres, file)
    const config = test.framework === 'next' ? 'lib/auth.ts' : 'auth.ts'
    await node(
      `${test.name}: sign-in flow`,
      [`--env-file=${envFile}`, join(root, 'harness', RUNNER), test.run, config],
      cwd,
      { SMOKE_FILE: file },
    )
  } finally {
    await postgres.close(test.name)
  }
}

/**
 * Creates tables from the CLI's SQL, for the cases whose own tool can't run here: Prisma
 * Migrate downloads an engine, and Wrangler applies the migrations of a Worker.
 */
async function applySql(test, cwd, cli, postgres, file) {
  const provider = test.run === 'postgres' ? 'postgres' : 'sqlite'
  const args = [
    'generate',
    '--yes',
    '--adapter',
    'sql',
    '--provider',
    provider,
    '--output',
    'tables.sql',
  ]
  await node(`${test.name}: SQL`, [cli, ...args], cwd)
  if (provider === 'postgres') await postgres.apply(test.name, join(cwd, 'tables.sql'))
  else {
    const Database = require('better-sqlite3')
    const db = new Database(join(cwd, file))
    db.exec(readFileSync(join(cwd, 'tables.sql'), 'utf8'))
    db.close()
  }
}

/** Type-checks every generated file in memory-bounded batches against the real packages. */
async function checkTypes(root) {
  writeFileSync(join(root, 'shims.d.ts'), SHIMS)
  const compilerOptions = {
    target: 'ES2023',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    allowImportingTsExtensions: true,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    types: ['node'],
    jsx: 'react-jsx',
    noEmit: true,
    skipLibCheck: true,
  }
  const tsc = require.resolve('typescript/bin/tsc')
  for (let i = 0; i < CASES.length; i += 16) {
    const batch = CASES.slice(i, i + 16)
    const config = join(root, `tsconfig.${i}.json`)
    const include = [
      'shims.d.ts',
      ...batch.flatMap((c) => [`apps/${c.name}/**/*.ts`, `apps/${c.name}/**/*.tsx`]),
    ]
    writeFileSync(
      config,
      JSON.stringify({ compilerOptions, include, exclude: ['apps/*/generated'] }),
    )
    await node(`Type-checking generated batch ${i / 16 + 1}`, [tsc, '-p', config], root)
  }
}

/** Generates every setup `init` offers, type-checks the files and signs in to the ones that run. */
export async function checkSetup(root) {
  const started = Date.now()
  linkPackages(root)
  // Copied next to the unpacked packages, so it imports those and not the workspace.
  copyFileSync(join(import.meta.dirname, RUNNER), join(root, 'harness', RUNNER))
  const postgres = await startPostgres()
  const queue = [...CASES]
  const failures = []
  const worker = async () => {
    for (let test = queue.shift(); test; test = queue.shift())
      await checkCase(test, root, postgres).catch((error) => failures.push(error.message))
  }
  try {
    const workers = Math.min(4, Math.max(2, availableParallelism() - 1))
    await Promise.all(Array.from({ length: workers }, worker))
  } finally {
    await postgres.stop()
  }
  await checkTypes(root).catch((error) => failures.push(error.message))
  if (failures.length > 0) throw new Error(`Generated setups failed:\n\n${failures.join('\n\n')}`)
  const ran = CASES.filter((test) => test.run).length
  process.stdout.write(
    `Packed CLI: ${CASES.length} generated setups type-check, and ${ran} of them passed sign-up, sign-in, session and sign-out (${Math.round((Date.now() - started) / 1000)} s).\n`,
  )
}
