import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { schemaDrift } from '../generators/drift'
import { planSchema, renderSchema } from '../generators/render'
import type { CliFlags } from '../io'
import type { LoadedAuth } from '../load-config'
import { type Finding, info, ok, warn } from './types'

/** Where `generate` writes, and where people usually move the file. */
const FILES = {
  drizzle: ['', 'src/', 'db/', 'src/db/', 'lib/', 'src/lib/'].map((dir) => `${dir}auth-schema.ts`),
  prisma: [
    'auth.prisma',
    'prisma/auth.prisma',
    'prisma/schema/auth.prisma',
    'prisma/schema.prisma',
    'schema.prisma',
  ],
} as const

const outdated = (what: string, problems: readonly string[]): Finding =>
  warn(
    `${what} lacks ${problems.length} ${problems.length === 1 ? 'thing' : 'things'} your setup needs, such as: ${problems[0]}. Run \`npx @authward/cli generate\`, then migrate.`,
  )

/** Compares the Drizzle schema or Prisma client and file with the tables the setup needs. */
export async function schemaFileCheck(
  loaded: LoadedAuth,
  flags: CliFlags,
  cwd: string,
): Promise<Finding> {
  const { adapter, tables } = loaded
  const { id } = adapter
  if (id !== 'drizzle' && id !== 'prisma')
    return info('Run `npx @authward/cli generate` after each upgrade to keep your schema current.')
  const problems =
    typeof adapter.schemaProblems === 'function'
      ? (adapter.schemaProblems() as readonly string[])
      : []
  if (problems.length > 0)
    return outdated(`Your ${id === 'drizzle' ? 'schema' : 'client'}`, problems)
  const file = (flags.output ? [flags.output] : FILES[id]).find((name) =>
    existsSync(resolve(cwd, name)),
  )
  if (!file)
    return info(
      'No schema file found to check. Pass --output with its path, or run `npx @authward/cli generate --check` in CI.',
    )
  const expected = await renderSchema(planSchema({ ...flags, adapter: id }, loaded, cwd), loaded)
  const drift = schemaDrift(id, tables, expected, readFileSync(resolve(cwd, file), 'utf8'))
  return drift.length > 0 ? outdated(file, drift) : ok(`${file} is up to date.`)
}
