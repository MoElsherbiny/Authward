// Type-checks every published entry point the way a TypeScript user's app sees it: one small
// file per export subpath, against the unpacked packages, under both module resolution modes
// new projects use, with `skipLibCheck` off. This is also the ground @arethetypeswrong/cli
// covers for packages that ship ESM only (ADR 0003): its other checks compare CommonJS and
// ESM copies, which don't exist here, so it isn't a dependency.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { exportEntries } from './index.mjs'

/** The module settings to check: Node.js itself, and a bundler such as Vite or Next.js. */
export const MODES = {
  nodenext: { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext },
  bundler: { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
}

const OPTIONAL_PEER = 'its declarations import an optional peer that most apps leave out'
const DOM_CLASH =
  'React Native declares its own Request, Blob and URL, which clash with the DOM ones'

/**
 * Third-party packages whose own declarations don't pass with `skipLibCheck` off, each with
 * the reason. Errors in any other package, and in every `@authward/*` one, fail the check.
 */
export const THIRD_PARTY = {
  '@adonisjs/application': OPTIONAL_PEER,
  '@adonisjs/core': OPTIONAL_PEER,
  '@adonisjs/fold':
    'a type argument in its tracing channels breaks the constraint @types/node sets',
  'drizzle-orm': 'the declarations of the dialects it bundles have errors of their own',
  'react-native': DOM_CLASH,
  typescript: DOM_CLASH,
}

/** The import path of every entry point that declares types. */
export function typedEntries(manifest) {
  return exportEntries(manifest)
    .filter(({ condition }) => condition === 'types')
    .map(({ subpath }) => manifest.name + subpath.slice(1))
}

/** The package a file belongs to: `react` for `/x/node_modules/react/index.d.ts`. */
export function packageOf(path) {
  const inside = path.replaceAll('\\', '/').split('/node_modules/')
  if (inside.length < 2) return undefined
  const parts = inside.at(-1).split('/')
  return parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function describe(diagnostic, mode) {
  const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
  if (!diagnostic.file) return `${mode}: ${text} (TS${diagnostic.code})`
  const { fileName } = diagnostic.file
  const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
  const where = fileName.split('/node_modules/').at(-1)
  return `${mode}: ${where}:${line + 1} ${text} (TS${diagnostic.code})`
}

function checkMode(dir, files, mode) {
  const program = ts.createProgram(files, {
    ...MODES[mode],
    target: ts.ScriptTarget.ES2023,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: false,
    noEmit: true,
    types: ['node'],
    typeRoots: [join(dir, 'node_modules/@types'), join(dir, '../node_modules/@types')],
  })
  return ts
    .getPreEmitDiagnostics(program)
    .filter(({ file }) => !(file && packageOf(file.fileName) in THIRD_PARTY))
    .map((diagnostic) => describe(diagnostic, mode))
}

/** Writes one file per import path into `dir` and returns every type error, as lines. */
export function consumerTypeProblems(dir, specifiers) {
  const folder = join(dir, 'types')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  const files = specifiers.map((specifier) => {
    const file = join(folder, `${specifier.replace(/\W+/g, '-').replace(/^-/, '')}.ts`)
    writeFileSync(file, `export * as entry from '${specifier}'\n`)
    return file
  })
  return Object.keys(MODES).flatMap((mode) => checkMode(dir, files, mode))
}
