import { commandHelp, HELP, misplacedOption, parseCommand } from './command-spec'
import { doctorCommand } from './commands/doctor'
import { generateCommand } from './commands/generate'
import { initCommand } from './commands/init'
import { mcpCommand } from './commands/mcp'
import { migrateCommand } from './commands/migrate'
import { resealCommand } from './commands/reseal'
import { secretCommand } from './commands/secret'
import { skillsCommand } from './commands/skills'
import { uiCommand } from './commands/ui'
import { upgradeCommand } from './commands/upgrade'
import { CliError, type CliFlags, type CliIo } from './io'
import { cliVersion } from './version'

type Command = (args: readonly string[], flags: CliFlags, io: CliIo) => number | Promise<number>

const RUNNERS: Readonly<Record<string, Command>> = {
  init: (_args, flags, io) => initCommand(flags, io),
  skills: skillsCommand,
  generate: (_args, flags, io) => generateCommand(flags, io),
  migrate: (_args, flags, io) => migrateCommand(flags, io),
  secret: (_args, _flags, io) => secretCommand(io),
  reseal: (_args, flags, io) => resealCommand(flags, io),
  doctor: (_args, flags, io) => doctorCommand(flags, io),
  upgrade: (_args, flags, io) => upgradeCommand(flags, io),
  ui: uiCommand,
  mcp: (args, _flags, io) => mcpCommand(args, io),
}

async function dispatch(argv: readonly string[], io: CliIo): Promise<number> {
  const { command, args, flags, help, version } = parseCommand(argv)
  if (version) {
    io.out(cliVersion())
    return 0
  }
  if (help || command === undefined || command === 'help') {
    // Both `help generate` and `generate --help` show one command.
    const topic = command === 'help' ? args[0] : command
    io.out((topic === undefined ? undefined : commandHelp(topic)) ?? HELP)
    return 0
  }
  const runner = Object.hasOwn(RUNNERS, command) ? RUNNERS[command] : undefined
  if (!runner) {
    io.err(`Unknown command "${command}".\n\n${HELP}`)
    return 1
  }
  const misplaced = misplacedOption(command, Object.keys(flags))
  if (misplaced) throw new CliError(misplaced)
  return await runner(args, flags, io)
}

/**
 * Runs one CLI command and returns the exit code. Problems the person can fix are
 * printed as one line, with no stack trace.
 */
export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    return await dispatch(argv, io)
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    io.err(error.message)
    return 1
  }
}
