import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

/** In-process PostgreSQL servers, one per case, that speak the real wire protocol. */
export async function startPostgres() {
  const running = new Map()
  return {
    /** Starts a fresh database and returns its connection string. */
    async database(name) {
      const db = await PGlite.create()
      const server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1', maxConnections: 20 })
      await server.start()
      running.set(name, { db, server })
      const { port } = new URL(`tcp://${server.getServerConn()}`)
      return `postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`
    },
    /** Runs a SQL file, for the cases with no migration tool of their own. */
    async apply(name, file) {
      await running.get(name).db.exec(readFileSync(file, 'utf8'))
    },
    /** Closes one case's PGlite instance immediately so WASM RAM doesn't accumulate. */
    async close(name) {
      const entry = running.get(name)
      if (!entry) return
      running.delete(name)
      await entry.server.stop()
      await entry.db.close()
    },
    async stop() {
      for (const name of [...running.keys()]) await this.close(name)
    },
  }
}
