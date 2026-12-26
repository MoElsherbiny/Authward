import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

/** An existing Drizzle config, as far as `init` needs to know it. */
export interface DrizzleProject {
  /** The config file, which `init` never changes. */
  readonly config: string
  readonly dialect: string | undefined
  /** Where the auth schema goes: next to the schema the config already lists. */
  readonly authSchema: string
}

const CONFIGS = [
  'drizzle.config.ts',
  'drizzle.config.mts',
  'drizzle.config.js',
  'drizzle.config.mjs',
]

/** The schema file `init` uses when the project has no Drizzle config yet. */
export const AUTH_SCHEMA = 'auth-schema.ts'

function authSchemaBeside(schema: string | undefined): string {
  if (schema === undefined) return AUTH_SCHEMA
  const path = posix.normalize(schema.replace(/\\/g, '/'))
  // A schema can be a file, a folder or a glob such as ./src/db/schema/*.ts.
  const glob = path.search(/[*{?[]/)
  const file = glob >= 0 ? `${path.slice(0, glob)}x` : path
  const dir = glob >= 0 || /\.\w+$/.test(file) ? posix.dirname(file) : file
  // The path ends up in a command to copy, so anything unusual falls back to the root.
  return /^[\w@][\w@./-]*$|^\.$/.test(dir) ? posix.join(dir, AUTH_SCHEMA) : AUTH_SCHEMA
}

/** Reads the dialect and schema path of an existing Drizzle config, without running it. */
export function readDrizzle(cwd: string): DrizzleProject | undefined {
  const config = CONFIGS.find((name) => existsSync(join(cwd, name)))
  if (!config) return undefined
  const text = readFileSync(join(cwd, config), 'utf8')
  const value = (name: string): string | undefined =>
    new RegExp(`\\b${name}\\s*:\\s*\\[?\\s*['"\`]([^'"\`\\n]+)['"\`]`).exec(text)?.[1]
  return { config, dialect: value('dialect'), authSchema: authSchemaBeside(value('schema')) }
}
