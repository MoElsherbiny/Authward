/**
 * @authward/cli: generate schemas, run migrations and create secrets. Run it with
 * `npx @authward/cli`. The functions here let tools run the same commands in code.
 * @packageDocumentation
 */

export { HELP } from './command-spec'
export { createSecret } from './commands/secret'
export {
  camelCase,
  type DrizzleProvider,
  type DrizzleSchemaOptions,
  generateDrizzleSchema,
} from './generators/drizzle'
export { CliError, type CliFlags, type CliIo } from './io'
export { run } from './run'
