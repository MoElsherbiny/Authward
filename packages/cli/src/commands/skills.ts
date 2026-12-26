import { detectProject } from '../init/detect'
import { AGENTS, pick } from '../init/options'
import { addSkills, installedAuthwardPackages, skillRoots } from '../init/skills'
import { CliError, type CliFlags, type CliIo } from '../io'

/**
 * `authward skills add` copies the AI agent skill of every Authward package in your
 * package.json into the folders your AI coding tools read. Run it after you add or update
 * a package; `--overwrite` refreshes skills that are already there.
 */
export function skillsCommand(args: readonly string[], flags: CliFlags, io: CliIo): number {
  if (args[0] !== 'add' || args.length > 1)
    throw new CliError('Use `authward skills add`, with --agent claude or agents to pick one tool.')
  const agent = pick('agent', flags.agent, AGENTS) ?? 'all'
  const packages = installedAuthwardPackages(new Set(detectProject(io.cwd).dependencies.keys()))
  if (packages.length === 0)
    throw new CliError('No Authward packages in package.json. Run `npx @authward/cli init` first.')
  const report = addSkills(io.cwd, packages, agent, flags.overwrite === true)
  const where = skillRoots(agent).join(' and ')
  if (report.added.length > 0) io.out(`Added to ${where}: ${report.added.join(', ')}`)
  if (report.kept.length > 0)
    io.out(`Kept ${report.kept.join(', ')}, already there. Add --overwrite to refresh them.`)
  if (report.missing.length > 0)
    io.out(`No skill found for ${report.missing.join(', ')}. Install your packages first.`)
  return 0
}
