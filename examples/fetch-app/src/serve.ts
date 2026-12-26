import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

type Handler = (request: Request) => Promise<Response>

/** A running server: the free port it got, and how to stop it. */
export interface Server {
  readonly port: number
  stop(): Promise<void>
}

interface Runtimes {
  readonly Bun?: {
    serve(options: { port: number; hostname: string; fetch: Handler }): {
      port: number
      stop(force: boolean): Promise<void>
    }
  }
  readonly Deno?: {
    serve(
      options: { port: number; hostname: string; onListen: () => void },
      handler: Handler,
    ): { addr: { port: number }; shutdown(): Promise<void> }
  }
}

const { Bun, Deno } = globalThis as Runtimes

async function listen(handler: Handler): Promise<Server> {
  const address = { port: 0, hostname: '127.0.0.1' }
  if (Bun) {
    const server = Bun.serve({ ...address, fetch: handler })
    return { port: server.port, stop: () => server.stop(true) }
  }
  if (Deno) {
    const server = Deno.serve({ ...address, onListen: () => {} }, handler)
    return { port: server.addr.port, stop: () => server.shutdown() }
  }
  const { createAdaptorServer } = await import('@hono/node-server')
  const server = createAdaptorServer({ fetch: handler })
  server.listen(0, address.hostname)
  await once(server, 'listening')
  return {
    port: (server.address() as AddressInfo).port,
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

/** Serves an app with the runtime's own HTTP server, on a port the system picks. */
export async function serve(createHandler: (port: number) => Handler): Promise<Server> {
  let handler: Handler = async () => new Response('Starting', { status: 503 })
  const server = await listen((request) => handler(request))
  handler = createHandler(server.port)
  return server
}
