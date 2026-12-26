import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Choice, CliIo, PackageManager } from '../src/io'
import { fakeIo, tempDir } from './helpers'

/** A project folder with this package.json and .gitignore. */
export function initProject(
  pkg: Record<string, unknown> = {},
  gitignore: string | undefined = '.env*\n',
): string {
  const root = tempDir()
  writeFileSync(join(root, 'package.json'), JSON.stringify(pkg))
  if (gitignore !== undefined) writeFileSync(join(root, '.gitignore'), gitignore)
  return root
}

/** Lays out an installed Authward package with a skill, as npm would. */
export function installSkill(root: string, short: string, name = `authward-${short}`): string {
  const dir = join(root, 'node_modules/@authward', short)
  mkdirSync(join(dir, 'skill/references'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `@authward/${short}` }))
  writeFileSync(
    join(dir, 'skill/SKILL.md'),
    `---\nname: ${name}\ndescription: Use @authward/${short}.\n---\n\n# ${short}\n`,
  )
  writeFileSync(join(dir, 'skill/references/api.md'), `# ${short} API\n`)
  return dir
}

type Installs = { manager: PackageManager; args: readonly string[] }[]

/** A terminal for init: answers come from `picks` in order, installs are recorded. */
export function initIo(
  cwd: string,
  options: {
    picks?: (string | boolean | undefined)[]
    interactive?: boolean
    installCode?: number
  } = {},
): CliIo & ReturnType<typeof fakeIo> & { installs: Installs; questions: string[] } {
  const base = fakeIo(true)
  const installs: Installs = []
  const questions: string[] = []
  const picks = [...(options.picks ?? [])]
  return {
    ...base,
    cwd,
    interactive: options.interactive ?? false,
    select: async <T extends string>(question: string, _c: readonly Choice<T>[], initial: T) => {
      questions.push(question)
      const next = picks.length > 0 ? picks.shift() : initial
      return next as T | undefined
    },
    ask: async (question: string, initial: boolean) => {
      questions.push(question)
      const next = picks.length > 0 ? picks.shift() : initial
      return next as boolean | undefined
    },
    install: async (manager, args) => {
      installs.push({ manager, args })
      return options.installCode ?? 0
    },
    installs,
    questions,
  }
}
