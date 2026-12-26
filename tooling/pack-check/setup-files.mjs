/** Declarations a framework's own tooling writes, for the frameworks not installed here. */
export const SHIMS = `
declare module '$env/dynamic/private' { export const env: Record<string, string | undefined> }
declare module '$app/environment' { export const dev: boolean; export const building: boolean }
declare module 'astro:env/server' { export const getSecret: (key: string) => string | undefined }
declare module '@tanstack/react-router' {
  type Handler = (context: { request: Request }) => Response | Promise<Response>
  export function createFileRoute(path: string): (options: {
    server: { handlers: { [K in 'GET' | 'POST' | 'PUT' | 'DELETE']?: Handler } }
  }) => unknown
}
declare module '*.css'
interface ImportMeta { readonly env?: { readonly PROD: boolean } }
declare function defineEventHandler<T>(handler: T): T
`

const SETUP = {
  express: ["import express from 'express'", 'const app = express()'],
  hono: ["import { Hono } from 'hono'", 'const app = new Hono()'],
  cloudflare: ["import { Hono } from 'hono'", ''],
  fastify: ["import fastify from 'fastify'", 'const app = fastify()'],
  koa: ["import Koa from 'koa'", 'const app = new Koa()'],
}

/** Builds a server file from the mount lines `init` printed, so those are type-checked too. */
export function mountFile(framework, output) {
  const setup = SETUP[framework]
  if (!setup) return undefined
  const lines = output.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith('Serve the auth routes'))
  if (start < 0) throw new Error(`init printed no mount step for ${framework}.`)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => !line.startsWith('  '))
  const mount = rest.slice(0, end < 0 ? undefined : end).map((line) => line.trim())
  const imports = mount.filter((line) => line.startsWith('import '))
  const code = mount.filter((line) => !line.startsWith('import '))
  return `${[setup[0], ...imports, setup[1], ...code, 'export default app'].join('\n')}\n`
}

/** What a screen imports by the docs: the kit, and the helpers and styles in ui-core. */
export function screenFile(ui) {
  return `import '@authward/ui-core/styles.css'
import { safeRedirect } from '@authward/ui-core'
import * as kit from '@authward/${ui}-ui'
export { kit, safeRedirect }
`
}
