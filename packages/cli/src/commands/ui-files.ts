import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { CliError } from '../io'

/** One file to copy: its path inside the screens folder and its text. */
export interface UiFile {
  readonly path: string
  readonly text: string
}

const IMPORT = /from '(\.{1,2}\/[^']+)'/g
const NAME = /^[a-z][a-z0-9-]{0,40}$/
const INTERNAL = new Set(['sign-in-options'])
const PAGE_SCREENS = ['auth-page'] as const

/** True when `child` is `parent` or a path inside it. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** True when code in `cwd` can import this package. pnpm hides packages you don't list. */
export function hasPackage(cwd: string, name: string): boolean {
  let dir = resolve(cwd)
  for (;;) {
    if (existsSync(join(dir, 'node_modules', name, 'package.json'))) return true
    const parent = dirname(dir)
    if (parent === dir) return false
    dir = parent
  }
}

/**
 * Finds the source of `@authward/react-ui` as installed in the project, so the copied
 * screens match the version the project already uses.
 */
export function findUiSource(cwd: string): { src: string; version: string } {
  // Walks up from the project like Node does, but never into global folders or NODE_PATH,
  // so the screens always come from this project's own install.
  let dir = resolve(cwd)
  for (;;) {
    const pkg = join(dir, 'node_modules', '@authward', 'react-ui')
    if (existsSync(join(pkg, 'src', 'forms'))) {
      const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as {
        version?: unknown
      }
      const version = typeof manifest.version === 'string' ? manifest.version : 'unknown'
      return { src: join(pkg, 'src'), version: version.replace(/[^\w.+-]/g, '') }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new CliError(
    'Install @authward/react-ui first, such as with `npm install @authward/react-ui`.',
  )
}

/** The screens that can be copied, by file name, such as `sign-in` or `auth-page`. */
export function listScreens(src: string): string[] {
  const forms = readdirSync(join(src, 'forms'))
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => file.slice(0, -4))
    .filter((name) => !INTERNAL.has(name))
  const pages = PAGE_SCREENS.filter((name) => existsSync(join(src, 'pages', `${name}.tsx`)))
  return [...forms, ...pages].sort()
}

function entryFile(src: string, name: string): string {
  const page = join('pages', `${name}.tsx`)
  return PAGE_SCREENS.includes(name as (typeof PAGE_SCREENS)[number]) && existsSync(join(src, page))
    ? page
    : join('forms', `${name}.tsx`)
}

function resolveImport(src: string, from: string, spec: string): string {
  const base = resolve(dirname(join(src, from)), spec)
  for (const candidate of [`${base}.tsx`, `${base}.ts`]) {
    if (isInside(src, candidate) && existsSync(candidate)) return relative(src, candidate)
  }
  throw new CliError(`The screen source imports "${spec}", which isn't in the package.`)
}

/**
 * The files the chosen screens need: each screen and every file it imports from the same
 * package, followed one level at a time. Package imports, such as `react`, stay imports. The
 * provider always comes along, because copied screens read a context of their own.
 */
export function collectFiles(src: string, names: readonly string[]): UiFile[] {
  const screens = listScreens(src)
  const wanted = names.includes('all') ? screens : [...new Set(names)]
  for (const name of wanted) {
    if (!(NAME.test(name) && screens.includes(name))) {
      throw new CliError(`Unknown screen "${name}". Choose from: ${screens.join(', ')}.`)
    }
  }
  const seen = new Map<string, string>()
  const queue = wanted.map((name) => entryFile(src, name))
  if (existsSync(join(src, 'provider.tsx'))) queue.push('provider.tsx')
  while (queue.length > 0) {
    const path = queue.shift() as string
    if (seen.has(path)) continue
    const text = readFileSync(join(src, path), 'utf8')
    seen.set(path, text)
    for (const match of text.matchAll(IMPORT)) {
      queue.push(resolveImport(src, path, match[1] as string))
    }
  }
  return [...seen]
    .map(([path, text]) => ({ path, text }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** Marks a copied file as the app's own, and as client code for React Server Components. */
export function withHeader(text: string, version: string): string {
  return `'use client'\n// Copied from @authward/react-ui ${version}. It's your code now: change it as you like.\n\n${text}`
}
