import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { detectProject } from '../init/detect'
import { installArgs, withVersions } from '../init/plan'
import { CliError, type CliFlags, type CliIo, type PackageManager } from '../io'
import { cliVersion, isNewer, matchesVersion } from '../version'

const MANAGERS: readonly PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun']

function pickManager(flags: CliFlags, detected: PackageManager): PackageManager {
  if (flags.pm === undefined) return detected
  const found = MANAGERS.find((manager) => manager === flags.pm)
  if (!found) throw new CliError(`Unknown --pm "${flags.pm}". Use one of: ${MANAGERS.join(', ')}.`)
  return found
}

/** An Authward package the project lists, and the range it has now. */
interface Listed {
  readonly name: string
  readonly range: string
  readonly dev: boolean
}

/** Ranges that point at a folder or a workspace are the project's own business. */
const LOCAL = /^(?:workspace|file|link|portal|catalog):/

function listed(cwd: string): Listed[] {
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as Record<
    string,
    Readonly<Record<string, string>> | undefined
  >
  const read = (field: string, dev: boolean): Listed[] =>
    Object.entries(manifest[field] ?? {})
      .filter(([name, range]) => name.startsWith('@authward/') && !LOCAL.test(range))
      .map(([name, range]) => ({ name, range, dev }))
  return [...read('dependencies', false), ...read('devDependencies', true)]
}

async function install(io: CliIo, manager: PackageManager, args: readonly string[]) {
  const code = (await io.install?.(manager, args)) ?? 1
  if (code !== 0)
    throw new CliError(
      `${manager} stopped with an error. Run it yourself: ${manager} ${args.join(' ')}`,
    )
}

/**
 * `authward upgrade` moves every Authward package of the project to the version of this CLI in
 * one step. They are released together, and mixing versions is not supported.
 */
export async function upgradeCommand(flags: CliFlags, io: CliIo): Promise<number> {
  // Reads package.json first, so a missing or broken one gets a clear message.
  const manager = pickManager(flags, detectProject(io.cwd).manager)
  const target = cliVersion()
  const packages = listed(io.cwd)
  if (packages.length === 0) throw new CliError('package.json lists no @authward packages.')
  const ahead = packages.find(({ range }) => isNewer(range, target))
  if (ahead)
    throw new CliError(
      `${ahead.name} is at ${ahead.range}, newer than this CLI (${target}). Run \`npx @authward/cli@latest upgrade\`.`,
    )
  if (packages.every(({ range }) => matchesVersion(range, target))) {
    io.out(
      `All @authward packages are already at ${target}. Run \`npx @authward/cli@latest upgrade\` to move to a newer release.`,
    )
    return 0
  }
  for (const { name, range } of packages) io.out(`${name}  ${range} -> ${target}`)
  const commands = [false, true]
    .map((dev) => ({ dev, names: packages.filter((item) => item.dev === dev) }))
    .filter(({ names }) => names.length > 0)
    .map(({ dev, names }) =>
      installArgs(
        manager,
        withVersions(
          names.map(({ name }) => name),
          target,
        ),
        dev,
      ),
    )
  if (flags.preview) {
    for (const args of commands) io.out(`Would run: ${manager} ${args.join(' ')}`)
    return 0
  }
  if (!flags.yes && !(await io.confirm(`Install version ${target} of these packages?`))) {
    io.out('Nothing was changed.')
    return 1
  }
  for (const args of commands) await install(io, manager, args)
  io.out('Next: read the release notes, then run `npx @authward/cli doctor` to check the schema.')
  return 0
}
