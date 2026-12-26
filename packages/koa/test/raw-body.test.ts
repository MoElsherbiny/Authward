import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import Koa from 'koa'
import { afterEach, describe, expect, it } from 'vitest'
import { authMiddleware } from '../src'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function listen(app: Koa): Promise<string> {
  const server = createServer(app.callback())
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('@authward/koa rawBody forwarding', () => {
  it.each(['string', 'buffer'] as const)(
    'forwards ctx.request.rawBody (%s) to preserve exact webhook bytes',
    async (kind) => {
      const seen: string[] = []
      const app = new Koa()
      app.use(async (ctx, next) => {
        const chunks: Buffer[] = []
        for await (const chunk of ctx.req) chunks.push(chunk as Buffer)
        const buf = Buffer.concat(chunks)
        const koaReq = ctx.request as { body?: unknown; rawBody?: unknown }
        koaReq.rawBody = kind === 'string' ? buf.toString('utf8') : buf
        koaReq.body = JSON.parse(buf.toString('utf8'))
        await next()
      })
      app.use(
        authMiddleware({
          handler: async (request) => {
            seen.push(await request.text())
            return Response.json({ ok: true })
          },
          api: {},
        }),
      )

      const base = await listen(app)
      const exactPayload = '{"z":  1, "a": 2}\n'
      const res = await fetch(`${base}/api/auth/stripe/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: exactPayload,
      })

      expect(res.status).toBe(200)
      expect(seen).toEqual([exactPayload])
    },
  )
})
