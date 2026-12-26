import { AuthwardError, type TableDefinition } from '@authward/core'
import { modelName, type PrismaProvider } from './prisma-schema'

/** The arguments the adapter passes to a Prisma model. */
export interface Args {
  readonly where?: Record<string, unknown>
  readonly data?: Record<string, unknown>
  readonly select?: Record<string, unknown>
  readonly take?: number
  readonly skip?: number
  readonly orderBy?: readonly Record<string, unknown>[]
}

type Row = Record<string, unknown>

/** One model of a Prisma client. */
export interface Delegate {
  create(args: Args): Promise<Row>
  findFirst(args: Args): Promise<Row | null>
  findMany(args: Args): Promise<Row[]>
  updateMany(args: Args): Promise<{ count: number }>
  delete(args: Args): Promise<Row>
  deleteMany(args: Args): Promise<{ count: number }>
  count(args: Args): Promise<number>
}

/** A Prisma client, whatever models it has. */
export type Client = Record<string, unknown> & {
  $transaction?<R>(run: (tx: Client) => Promise<R>): Promise<R>
  $disconnect?(): Promise<void>
  /** Prisma's own fields, read with care: a release may drop them. */
  readonly _activeProvider?: unknown
  readonly _runtimeDataModel?: {
    readonly models?: Readonly<
      Record<string, { readonly fields?: readonly { readonly name: string }[] }>
    >
  }
}

/** Custom model names by table. */
export type ModelNames = Readonly<Record<string, string>> | undefined

const PROVIDERS: Readonly<Record<string, PrismaProvider>> = {
  postgresql: 'postgresql',
  postgres: 'postgresql',
  mysql: 'mysql',
  sqlite: 'sqlite',
  sqlserver: 'sqlserver',
  cockroachdb: 'cockroachdb',
}

/** The database a client was generated for, when it says so. */
export function providerOf(client: Client): PrismaProvider | undefined {
  return typeof client._activeProvider === 'string' ? PROVIDERS[client._activeProvider] : undefined
}

/** The client property that holds a table's model. */
export function delegateName(table: string, models: ModelNames): string {
  const mapped = models?.[table]
  if (mapped) return mapped
  const name = modelName(table)
  return name.charAt(0).toLowerCase() + name.slice(1)
}

/** The model of a table. */
export function delegateOf(client: Client, table: TableDefinition, models: ModelNames): Delegate {
  const delegate = client[delegateName(table.name, models)]
  if (!delegate)
    throw new AuthwardError('INTERNAL_ERROR', {
      message: `Prisma has no model for the "${table.name}" table. Run \`npx @authward/cli generate --adapter prisma\`, or name it in the adapter's \`models\` option.`,
    })
  return delegate as Delegate
}

/** Models and fields the generated client lacks. Empty when it is complete or does not say. */
export function schemaProblems(
  client: Client,
  tables: readonly TableDefinition[],
  models: ModelNames,
): string[] {
  const known = Object.entries(client._runtimeDataModel?.models ?? {})
  if (known.length === 0) return []
  const fields = new Map(
    known.map(([name, model]) => [
      name.charAt(0).toLowerCase() + name.slice(1),
      new Set((model.fields ?? []).map((field) => field.name)),
    ]),
  )
  return tables.flatMap((table) => {
    const delegate = delegateName(table.name, models)
    const found = fields.get(delegate)
    if (!found) return [`Prisma has no model for the "${table.name}" table`]
    return table.columns
      .filter((column) => !found.has(column.name))
      .map((column) => `the Prisma model for "${table.name}" has no field "${column.name}"`)
  })
}
