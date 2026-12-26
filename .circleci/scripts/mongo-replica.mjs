// Starts the one-node MongoDB replica set that the adapter's transaction tests need.
// CircleCI service containers can't run a setup command, so the job does it here.
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../packages/mongodb/package.json', import.meta.url))
const { MongoClient } = require('mongodb')

const URI = 'mongodb://127.0.0.1:27017/?directConnection=true'
const MAX_CONNECT_ATTEMPTS = 30
const MAX_PRIMARY_ATTEMPTS = 60
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function connectWithRetry() {
  let lastError
  for (let attempt = 1; attempt <= MAX_CONNECT_ATTEMPTS; attempt += 1) {
    const client = new MongoClient(URI, { serverSelectionTimeoutMS: 2000 })
    try {
      await client.connect()
      return client
    } catch (error) {
      lastError = error
      await client.close().catch(() => {})
      if (attempt < MAX_CONNECT_ATTEMPTS) await sleep(1000)
    }
  }
  throw new Error(`MongoDB did not accept connections in time: ${String(lastError)}`)
}

const client = await connectWithRetry()
try {
  const admin = client.db('admin')
  try {
    await admin.command({
      replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] },
    })
  } catch (error) {
    // A re-run finds the set already started, which is fine.
    if (!String(error).includes('already initialized')) throw error
  }
  let ready = false
  for (let attempt = 0; attempt < MAX_PRIMARY_ATTEMPTS; attempt += 1) {
    const hello = await admin.command({ hello: 1 })
    if (hello.isWritablePrimary) {
      ready = true
      break
    }
    await sleep(1000)
  }
  if (!ready) {
    throw new Error('MongoDB replica set rs0 did not become writable primary in time.')
  }
  process.stdout.write('MongoDB replica set rs0 is ready.\n')
} finally {
  await client.close()
}
