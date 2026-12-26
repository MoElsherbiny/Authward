/** Any class: the CLI only needs these names to exist, never what they do. */
class Placeholder {}

/** A stand-in for a Prisma client that `prisma generate` has not written yet. */
export const PRISMA_STUB: Readonly<Record<string, unknown>> = { PrismaClient: Placeholder }

/**
 * Modules that only exist inside a framework's own bundler or runtime. The CLI runs in plain
 * Node.js, so without these an auth file that reads `$env/dynamic/private` or imports
 * `server-only` could not be loaded. Call it after the env files are read.
 */
export function frameworkModules(): Record<string, unknown> {
  const env = { ...process.env }
  return {
    'server-only': {},
    'client-only': {},
    '$env/dynamic/private': { env },
    '$env/dynamic/public': { env },
    '$env/static/private': env,
    '$env/static/public': env,
    '$app/environment': { browser: false, building: false, dev: true, version: '' },
    '$app/server': { getRequestEvent: () => undefined, read: () => undefined },
    'astro:env/server': { ...env, getSecret: (name: string) => process.env[name] },
    'cloudflare:workers': {
      env,
      waitUntil: () => undefined,
      DurableObject: Placeholder,
      RpcTarget: Placeholder,
      WorkerEntrypoint: Placeholder,
      WorkflowEntrypoint: Placeholder,
    },
  }
}
