import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { gatherAnswers } from '../init/ask'
import { detectProject, type Project } from '../init/detect'
import { emailKeys } from '../init/email-code'
import { envFileFor, writeSecret } from '../init/env-file'
import { type InitFile, initFiles } from '../init/files'
import { socialKeys } from '../init/methods'
import { type Answers, DATABASES, EMAILS, FRAMEWORKS, ORMS, UIS } from '../init/options'
import {
  authwardPackages,
  installArgs,
  type PackagePlan,
  planPackages,
  withVersions,
} from '../init/plan'
import { applyHook, reviewHook, verifyHook } from '../init/review'
import { checkDestination, undoNewFile, writeNew } from '../init/safe-write'
import { addSkills, skillRoots } from '../init/skills'
import { nextSteps, previewSteps, type SecretResult } from '../init/steps'
import { CliError, type CliFlags, type CliIo, type PackageManager } from '../io'
import { authwardVersion } from '../version'
import { createSecret } from './secret'

const MANAGERS: readonly PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun']

function pickManager(flags: CliFlags, detected: PackageManager): PackageManager {
  if (flags.pm === undefined) return detected
  const found = MANAGERS.find((manager) => manager === flags.pm)
  if (!found) throw new CliError(`Unknown --pm "${flags.pm}". Use one of: ${MANAGERS.join(', ')}.`)
  return found
}

function label(list: readonly { value: string; label: string }[], value: string): string {
  return list.find((choice) => choice.value === value)?.label ?? value
}

function summary(answers: Answers, plan: PackagePlan, files: readonly InitFile[]): string[] {
  const orm = answers.orm === 'none' ? '' : ` with ${label(ORMS, answers.orm)}`
  const rows: [string, string][] = [
    ['Framework', label(FRAMEWORKS, answers.framework)],
    ['Database', `${label(DATABASES, answers.database)}${orm}`],
    ['Sign-in', answers.methods.join(', ')],
    ['Email', label(EMAILS, answers.email)],
    ['Screens', label(UIS, answers.ui)],
    ['Plugins', answers.features.join(', ') || 'None'],
    ['AI skills', answers.skills ? skillRoots(answers.agent).join(' and ') : 'None'],
    ['Install', plan.packages.join(' ') || 'Nothing new'],
    ['Dev install', plan.devPackages.join(' ') || 'Nothing new'],
    ['Files', files.map((file) => file.path).join(', ')],
  ]
  return rows.map(([name, value]) => `  ${name.padEnd(12)}${value}`)
}

async function install(io: CliIo, manager: PackageManager, plan: PackagePlan): Promise<boolean> {
  const runs = [
    { names: plan.packages, dev: false },
    { names: plan.devPackages, dev: true },
  ].filter((step) => step.names.length > 0)
  if (runs.length === 0) return true
  if (!io.install)
    throw new CliError("This terminal can't run the package manager. Pass --no-install.")
  for (const step of runs) {
    const args = installArgs(manager, step.names, step.dev)
    io.out(`Running ${manager} ${args.join(' ')}`)
    if ((await io.install(manager, args)) !== 0) {
      io.err(
        `${manager} failed, so no files were written. Check package and lockfile changes before retrying.`,
      )
      return false
    }
  }
  return true
}

function writeFiles(io: CliIo, files: readonly InitFile[], undo: Array<() => void>): void {
  for (const file of files) {
    if (writeNew(io.cwd, file.path, file.text) === 'written') {
      undo.push(undoNewFile(io.cwd, file.path, file.text))
      io.out(`Wrote ${file.path}`)
    } else io.out(`Kept your ${file.path}. It was already there.`)
  }
}

function skills(io: CliIo, answers: Answers, installed: boolean): void {
  if (!answers.skills) return
  const report = addSkills(io.cwd, authwardPackages(answers), answers.agent, false)
  const where = skillRoots(answers.agent).join(' and ')
  if (report.added.length > 0)
    io.out(`Added AI agent skills to ${where}: ${report.added.join(', ')}`)
  if (report.kept.length > 0) io.out(`Kept the skills already there: ${report.kept.join(', ')}`)
  if (!installed && report.missing.length > 0)
    io.out('Run `npx @authward/cli skills add` after you install, to add the AI agent skills.')
}

function finishSetup(
  io: CliIo,
  files: readonly InitFile[],
  answers: Answers,
  hook: Awaited<ReturnType<typeof reviewHook>>,
  runInstall: boolean,
): SecretResult {
  const undo: Array<() => void> = []
  try {
    for (const file of files) checkDestination(io.cwd, file.path)
    if (hook) verifyHook(io, hook)
    writeFiles(
      io,
      files.filter((file) => resolve(io.cwd, file.path) !== hook?.path),
      undo,
    )
    skills(io, answers, runInstall)
    const secret = writeSecret(io.cwd, envFileFor(answers.framework), createSecret())
    if (hook) applyHook(io, hook)
    return secret
  } catch (error) {
    for (const revert of undo.reverse()) {
      try {
        revert()
      } catch {
        io.err('Could not safely remove a generated file. Check the project before retrying.')
      }
    }
    io.err(
      'Setup stopped. Review remaining project files, environment, skills, package manifest and lockfile changes.',
    )
    throw error instanceof CliError
      ? error
      : new CliError('Could not finish setup. Check file permissions and try again.')
  }
}

async function approve(io: CliIo): Promise<boolean> {
  if (io.interactive === true && io.ask) return (await io.ask('Go ahead?', true)) === true
  return io.confirm('Go ahead?')
}

function previewFiles(
  io: CliIo,
  answers: Answers,
  project: Project,
  files: readonly InitFile[],
): void {
  for (const file of files)
    io.out((existsSync(resolve(io.cwd, file.path)) ? 'Keep ' : 'Create ') + file.path)
  io.out('After setup')
  for (const step of previewSteps(answers, project)) io.out(step)
}

function showPlan(
  io: CliIo,
  answers: Answers,
  plan: PackagePlan,
  files: readonly InitFile[],
): void {
  io.out('Authward will set up:')
  for (const line of summary(answers, plan, files)) io.out(line)
  const keys = [...socialKeys(answers), ...emailKeys(answers)]
  if (keys.length) io.out(`Configure ${keys.join(', ')} in the server environment before starting.`)
  if (answers.mode === 'quick')
    io.out('Local demo only. Restarting clears all accounts and sessions.')
  if (answers.mode === 'production')
    io.out(
      'Before deployment set AUTH_URL to the public HTTPS origin and choose an email sender, then run npx @authward/cli doctor --production.',
    )
}

/**
 * `npx @authward/cli init` sets Authward up in a project: it asks which framework and database
 * you use, installs only the packages they need, writes the auth file and adds the AI agent
 * skills. It edits supported hooks only with separate interactive approval.
 */
export async function initCommand(flags: CliFlags, io: CliIo): Promise<number> {
  const project = detectProject(io.cwd)
  const answers = await gatherAnswers(flags, io, project)
  if (!answers) {
    io.out('Setup stopped. Nothing was changed.')
    return 1
  }
  const wanted = planPackages(answers, project.dependencies)
  const version = authwardVersion(io.cwd, project.dependencies.get('@authward/core'))
  const plan = {
    packages: withVersions(wanted.packages, version),
    devPackages: withVersions(wanted.devPackages, version),
  }
  const manager = pickManager(flags, project.manager)
  const files = initFiles(answers, project)
  for (const file of files) checkDestination(io.cwd, file.path)
  showPlan(io, answers, plan, files)
  if (answers.framework === 'next' && project.layout.pagesOnly)
    io.out(
      'Your project has only the Pages Router. The auth route needs the App Router, which can run next to it.',
    )
  const hook = await reviewHook(io, files, !flags.yes && !flags.preview)
  if (flags.preview) {
    previewFiles(io, answers, project, files)
    io.out('Preview only. Nothing was changed.')
    return 0
  }
  if (flags.yes !== true && !(await approve(io))) {
    io.out('Setup stopped. Nothing was changed.')
    return 1
  }
  const runInstall = flags.install !== false
  if (runInstall && !(await install(io, manager, plan))) return 1
  const secret = finishSetup(io, files, answers, hook, runInstall)
  io.out('')
  io.out('Next steps')
  for (const step of nextSteps(answers, project, secret)) io.out(step)
  return 0
}
