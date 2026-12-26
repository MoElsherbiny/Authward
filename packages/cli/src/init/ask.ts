import { CliError, type CliFlags, type CliIo } from '../io'
import { type Asker, asker, Cancelled } from './asker'
import type { Project } from './detect'
import { METHODS, parseMethods } from './methods'
import {
  AGENTS,
  type Agent,
  type Answers,
  DATABASES,
  type Database,
  databasesFor,
  type Email,
  emailsFor,
  FRAMEWORKS,
  type Framework,
  HOSTS,
  type Host,
  ORMS,
  type Orm,
  ormsFor,
  pick,
  UIS,
} from './options'

const MODES = [
  { value: 'quick', label: 'Quick Start', hint: 'Temporary accounts for local testing' },
  {
    value: 'production',
    label: 'Production Setup',
    hint: 'Persistent storage and deployment checks',
  },
  { value: 'custom', label: 'Custom Setup', hint: 'Choose the integrations you need' },
] as const

function parseFeatures(flags: CliFlags, features: string): string[] {
  if (flags.plugins !== undefined) throw new CliError('Choose either --features or --no-plugins.')
  if (features === 'none') return []
  const list = features.split(',')
  if (list.some((f) => !['two-factor', 'audit', 'passkey'].includes(f)))
    throw new CliError('Use two-factor,audit,passkey or none for --features.')
  return [...new Set(list)]
}

async function chooseFeatures(flags: CliFlags, password: boolean, q?: Asker): Promise<string[]> {
  if (flags.features !== undefined) return parseFeatures(flags, flags.features)
  if (flags.plugins === false) return []
  if (!q || flags.plugins === true)
    return password || flags.plugins ? ['two-factor', 'audit'] : ['audit']
  const list: string[] = []
  if (password && (await q.ask('Offer two-factor sign-in?', true))) list.push('two-factor')
  if (await q.ask('Keep an audit log?', true)) list.push('audit')
  if (await q.ask('Offer passkey registration and sign-in?', false)) list.push('passkey')
  return list
}

function within<T extends string>(flag: string, value: T, allowed: readonly T[], why: string): T {
  if (allowed.includes(value)) return value
  throw new CliError(
    `--${flag} ${value} doesn't work with ${why}. Use one of: ${allowed.join(', ')}.`,
  )
}

async function chooseFramework(flags: CliFlags, project: Project, q?: Asker): Promise<Framework> {
  const given = pick('framework', flags.framework, FRAMEWORKS)
  if (given) return given
  if (q)
    return q.select('Which framework serves your app?', FRAMEWORKS, project.framework ?? 'next')
  if (project.framework) return project.framework
  throw new CliError("Pass --framework, such as --framework next. Your package.json didn't say.")
}

async function chooseDatabase(
  flags: CliFlags,
  project: Project,
  framework: Framework,
  q?: Asker,
): Promise<Database> {
  const choices = databasesFor(framework).filter(
    (option) => flags.mode !== 'production' || option.value !== 'memory',
  )
  const allowed = choices.map((choice) => choice.value)
  const label = FRAMEWORKS.find((choice) => choice.value === framework)?.label ?? framework
  const given = pick('database', flags.database, DATABASES)
  if (given) return within('database', given, allowed, label)
  const detected =
    project.database && allowed.includes(project.database) ? project.database : undefined
  if (q) return q.select('Which database?', choices, detected ?? allowed[0] ?? 'memory')
  if (detected) return detected
  throw new CliError(`Pass --database, such as --database ${allowed[0] ?? 'postgres'}.`)
}

async function chooseOrm(
  flags: CliFlags,
  project: Project,
  database: Database,
  framework: Framework,
  q?: Asker,
): Promise<Orm> {
  const allowed = ormsFor(database, framework)
  // The ORM the project already uses wins, so `init` never adds a second one.
  const first = allowed.find((orm) => orm === project.orm) ?? allowed[0] ?? 'none'
  const given = flags.orm === 'none' ? 'none' : pick('orm', flags.orm, ORMS)
  if (given) return within('orm', given, allowed, `the ${database} database`)
  if (!q || allowed.length < 2) return first
  const choices = ORMS.filter((choice) => allowed.includes(choice.value))
  return q.select('How should Authward talk to the database?', choices, first)
}

async function chooseEmail(
  flags: CliFlags,
  framework: Framework,
  signIn: { readonly password: boolean; readonly mode: string },
  q?: Asker,
): Promise<Email> {
  const choices = emailsFor(framework)
  const given = pick('email', flags.email, choices)
  if (given) return given
  if (!signIn.password) return 'none'
  if (!q || signIn.mode === 'quick') return 'console'
  return q.select('How should the server send verification and reset emails?', choices, 'console')
}

async function chooseHost(
  flags: CliFlags,
  framework: Framework,
  mode: string,
  q?: Asker,
): Promise<Host> {
  const given = pick('host', flags.host, HOSTS)
  if (given) return given
  // A Worker always runs on Cloudflare, and the demo never leaves this computer.
  if (framework === 'cloudflare') return 'cloudflare'
  if (!q || mode === 'quick') return 'unknown'
  return q.select(
    'Where will it run? Rate limits need the header with the visitor IP.',
    HOSTS,
    'unknown',
  )
}

async function chooseYesNo(
  value: boolean | undefined,
  question: string,
  q?: Asker,
): Promise<boolean> {
  if (value !== undefined) return value
  return q ? q.ask(question, true) : true
}

async function chooseAgent(flags: CliFlags, q?: Asker): Promise<Agent> {
  const given = pick('agent', flags.agent, AGENTS)
  if (given) return given
  return q ? q.select('Which AI coding tools do you use?', AGENTS, 'all') : 'all'
}

async function storage(
  flags: CliFlags,
  project: Project,
  framework: Framework,
  mode: string,
  q?: Asker,
): Promise<Database> {
  if (mode === 'quick' && flags.database && flags.database !== 'memory')
    throw new CliError('Quick Start uses memory. Choose custom for a database.')
  const database =
    mode === 'quick' ? 'memory' : await chooseDatabase({ ...flags, mode }, project, framework, q)
  if (mode === 'production' && database === 'memory')
    throw new CliError('Production Setup requires persistent storage.')
  return database
}
async function signInChoices(
  flags: CliFlags,
  mode: string,
  q?: Asker,
): Promise<{ methods: string[]; features: string[]; plugins: boolean }> {
  const methods = parseMethods(
    flags.methods ??
      (q && mode !== 'quick'
        ? await q.select('How can users sign in?', METHODS, 'password')
        : 'password'),
  )
  const features = await chooseFeatures(flags, methods.includes('password'), q)
  if (!methods.includes('password') && features.includes('two-factor'))
    throw new CliError(
      'Two-factor enrollment requires a password. Use --features audit,passkey for social sign-in only.',
    )
  const plugins = features.includes('two-factor') || features.includes('audit')
  return { methods, features, plugins }
}

/**
 * Collects every answer `init` needs. Flags answer their question, so nothing is asked
 * twice. Without a terminal, flags and what package.json shows fill everything in.
 * Resolves `undefined` when the person cancels.
 */
export async function gatherAnswers(
  flags: CliFlags,
  io: CliIo,
  project: Project,
): Promise<Answers | undefined> {
  const q = flags.yes || flags.preview ? undefined : asker(io)
  if (!q && !flags.preview && flags.yes !== true)
    throw new CliError(
      'No terminal to ask questions in. Pass --yes with flags, such as --framework next --database postgres.',
    )
  try {
    const mode =
      pick('mode', flags.mode, MODES) ??
      (q ? await q.select('Choose your setup', MODES, 'custom') : 'custom')
    const framework = await chooseFramework(flags, project, q)
    const database = await storage(flags, project, framework, mode, q)
    const orm = await chooseOrm(flags, project, database, framework, q)
    const ui =
      pick('ui', flags.ui, UIS) ??
      (q ? await q.select('Add ready-made sign-in screens?', UIS, 'none') : 'none')
    const { methods, features, plugins } = await signInChoices(flags, mode, q)
    const password = methods.includes('password')
    const email = await chooseEmail(flags, framework, { password, mode }, q)
    const host = await chooseHost(flags, framework, mode, q)
    const skills = await chooseYesNo(
      flags.skills,
      'Add AI agent skills, so your coding assistant knows Authward?',
      q,
    )
    const agent: Agent = skills ? await chooseAgent(flags, q) : 'all'
    const stack = { framework, database, orm, ui, host, email }
    return { mode, methods, features, plugins, skills, agent, ...stack }
  } catch (error) {
    if (error instanceof Cancelled) return undefined
    throw error
  }
}
