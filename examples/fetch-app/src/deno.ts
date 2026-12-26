// deno run --allow-net --allow-env=PORT,AUTH_SECRET src/deno.ts
import { createApp } from './app.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(
    options: { port: number; hostname: string },
    handler: (request: Request) => Promise<Response>,
  ): unknown
}

const port = Number(Deno.env.get('PORT') ?? 3000)
Deno.serve(
  { port, hostname: '127.0.0.1' },
  createApp({ port, secret: Deno.env.get('AUTH_SECRET') }),
)
