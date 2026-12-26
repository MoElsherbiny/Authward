/** One answer in a list the CLI asks the person to pick from. */
export interface Choice<T extends string = string> {
  readonly value: T
  readonly label: string
  readonly hint?: string | undefined
}

/** The package managers `init` can install with. */
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

/** Where the CLI reads and writes, so commands can be tested without a terminal. */
export interface CliIo {
  /** The folder paths are resolved from. */
  readonly cwd: string
  readonly out: (line: string) => void
  readonly err: (line: string) => void
  /** Asks a yes or no question. Resolves `false` when nobody can answer. */
  readonly confirm: (question: string) => Promise<boolean>
  /** True when a person can answer questions at this terminal. */
  readonly interactive?: boolean | undefined
  /** Asks the person to pick one answer. Resolves `undefined` when they cancel. */
  readonly select?:
    | (<T extends string>(
        question: string,
        choices: readonly Choice<T>[],
        initial: T,
      ) => Promise<T | undefined>)
    | undefined
  /** Asks a yes or no question with a default. Resolves `undefined` when they cancel. */
  readonly ask?: ((question: string, initial: boolean) => Promise<boolean | undefined>) | undefined
  /** Runs the package manager with these arguments and resolves its exit code. */
  readonly install?:
    | ((manager: PackageManager, args: readonly string[]) => Promise<number>)
    | undefined
}

/** Flags every command understands. */
export interface CliFlags {
  readonly config?: string
  readonly adapter?: string
  readonly provider?: string
  readonly output?: string
  /** generate: the PostgreSQL or SQL Server schema that holds the tables. */
  readonly schema?: string
  /** generate: write nothing, and fail when the file is out of date. */
  readonly check?: boolean
  /** generate: write only what changed since the last SQL file. */
  readonly diff?: boolean
  readonly yes?: boolean
  /** ui add: the folder to copy screens into. */
  readonly dir?: string
  /** ui add: replace files that are already there. */
  readonly overwrite?: boolean
  /** init: the framework, such as next or hono. */
  readonly framework?: string
  /** init: the database, such as postgres or d1. */
  readonly database?: string
  /** init: the ORM or query builder, such as drizzle. */
  readonly orm?: string
  /** init: the UI screens, such as react or none. */
  readonly ui?: string
  /** init: add the security plugins. `--no-plugins` turns them off. */
  readonly plugins?: boolean
  /** init and skills: add the AI agent skills. `--no-skills` turns them off. */
  readonly skills?: boolean
  /** init and skills: which AI coding tools to add skills for. */
  readonly agent?: string
  /** init: npm, pnpm, yarn or bun. Default: from your lockfile. */
  readonly pm?: string
  /** init: write files but don't run the package manager. */
  readonly install?: boolean
  /** Select quick, production or custom setup. */
  readonly mode?: string
  /** Initial sign-in methods for the generated server. */
  readonly methods?: string
  /** Comma-separated list of optional features. */
  readonly features?: string
  /** init: how the server sends email, such as resend or console. */
  readonly email?: string
  /** init: where the app runs, such as vercel. Decides the client IP header. */
  readonly host?: string
  /** Show the full error when the auth file can't be loaded. */
  readonly verbose?: boolean
  /** Preview without installing packages or writing files. */
  readonly preview?: boolean
  /** Require production readiness in doctor. */
  readonly production?: boolean
}

/** A message for the person at the terminal, shown without a stack trace. */
export class CliError extends Error {
  override readonly name = 'CliError'
}
