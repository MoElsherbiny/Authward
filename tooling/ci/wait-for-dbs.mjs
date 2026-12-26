#!/usr/bin/env node
// Waits until PostgreSQL, MySQL and SQL Server accept authenticated queries.
// Exits non-zero on timeout instead of falling through to flaky adapter test failures.
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../packages/kysely/package.json', import.meta.url))
const { Client: PgClient } = require('pg')
const mysql = require('mysql2/promise')
const { Connection: TediousConnection, Request: TediousRequest } = require('tedious')

const MAX_ATTEMPTS = 60
const RETRY_DELAY_MS = 2000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function probePostgres(url) {
  const client = new PgClient({ connectionString: url, connectionTimeoutMillis: 3000 })
  try {
    await client.connect()
    await client.query('SELECT 1')
  } finally {
    await client.end().catch(() => {})
  }
}

async function probeMysql(url) {
  const conn = await mysql.createConnection({ uri: url, connectTimeout: 3000 })
  try {
    await conn.query('SELECT 1')
  } finally {
    await conn.end().catch(() => {})
  }
}

function probeMssql(server, password) {
  return new Promise((resolve, reject) => {
    const conn = new TediousConnection({
      server,
      authentication: { type: 'default', options: { userName: 'sa', password } },
      options: {
        encrypt: true,
        trustServerCertificate: true,
        connectTimeout: 3000,
        requestTimeout: 3000,
      },
    })
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      conn.close()
      if (error) reject(error)
      else resolve()
    }
    conn.on('connect', (error) => {
      if (error) {
        finish(error)
        return
      }
      const req = new TediousRequest('SELECT 1', (reqError) => finish(reqError))
      conn.execSql(req)
    })
    conn.on('error', finish)
    conn.connect()
  })
}

async function waitFor(name, probe) {
  let lastError
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      await probe()
      process.stdout.write(`${name} is ready (attempt ${attempt}).\n`)
      return
    } catch (error) {
      lastError = error
      if (attempt < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS)
    }
  }
  throw new Error(
    `${name} did not become ready after ${MAX_ATTEMPTS} attempts: ${String(lastError)}`,
  )
}

const checks = []
if (process.env.POSTGRES_URL) {
  checks.push(waitFor('PostgreSQL', () => probePostgres(process.env.POSTGRES_URL)))
}
if (process.env.MYSQL_URL) {
  checks.push(waitFor('MySQL', () => probeMysql(process.env.MYSQL_URL)))
}
if (process.env.MSSQL_HOST && process.env.MSSQL_PASSWORD) {
  checks.push(
    waitFor('SQL Server', () => probeMssql(process.env.MSSQL_HOST, process.env.MSSQL_PASSWORD)),
  )
}

if (checks.length === 0) {
  process.stderr.write(
    'No database environment variables set (POSTGRES_URL, MYSQL_URL, MSSQL_HOST).\n',
  )
  process.exit(1)
}

try {
  await Promise.all(checks)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
}
