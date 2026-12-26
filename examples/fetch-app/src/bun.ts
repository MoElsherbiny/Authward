// bun run src/bun.ts
import { createApp } from './app.ts'

declare const Bun: {
  env: Record<string, string | undefined>
  serve(options: {
    port: number
    hostname: string
    fetch: (request: Request) => Promise<Response>
  }): unknown
}

const port = Number(Bun.env.PORT ?? 3000)
Bun.serve({ port, hostname: '127.0.0.1', fetch: createApp({ port, secret: Bun.env.AUTH_SECRET }) })
console.log(`Web-standard example on Bun at http://localhost:${port}`)
