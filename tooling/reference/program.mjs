import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ts } from './source.mjs'

const SOURCE_EXTENSIONS = ['.ts', '.tsx']

/** Maps a built file such as `./dist/react.js` back to its source file, if one exists. */
export function sourceFor(dir, built) {
  const stem = built
    .replace(/^\.\/dist\/(src\/|fesm2022\/[^/]+$)?/, './src/')
    .replace(/\.m?js$/, '')
  const candidates = /fesm2022/.test(built) ? ['./src/index'] : [stem]
  for (const candidate of candidates) {
    for (const ext of SOURCE_EXTENSIONS) {
      const file = join(dir, `${candidate}${ext}`)
      if (existsSync(file)) return file
    }
  }
  return null
}

function importPath(name, key) {
  return key === '.' ? `@authward/${name}` : `@authward/${name}/${key.slice(2)}`
}

/** Every public entry point: its import path and its source file. */
export function entryPoints(root) {
  const entries = []
  const packagesDir = join(root, 'packages')
  for (const name of readdirSync(packagesDir).sort()) {
    const dir = join(packagesDir, name)
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    for (const [key, value] of Object.entries(pkg.exports ?? {})) {
      const built = typeof value === 'string' ? value : (value.import ?? value.default)
      if (typeof built !== 'string' || !/\.m?js$/.test(built)) continue
      const file = sourceFor(dir, built)
      if (file) entries.push({ pkg: name, importPath: importPath(name, key), file })
    }
  }
  return entries
}

/** Every package's declared export keys (`packages/<pkg>/package.json#exports`). */
export function packageExports(root) {
  const result = {}
  const packagesDir = join(root, 'packages')
  for (const name of readdirSync(packagesDir).sort()) {
    const manifestPath = join(packagesDir, name, 'package.json')
    if (!existsSync(manifestPath)) continue
    const pkg = JSON.parse(readFileSync(manifestPath, 'utf8'))
    result[name] = Object.keys(pkg.exports ?? {})
  }
  const tsconfigPath = join(root, 'tooling/tsconfig/package.json')
  if (existsSync(tsconfigPath)) {
    const pkg = JSON.parse(readFileSync(tsconfigPath, 'utf8'))
    result.tsconfig = (pkg.files ?? []).map((file) => `./${file}`)
  }
  return result
}

/** One program over every entry point, with `@authward/*` pointed at the source. */
export function createProgram(root, entries) {
  const paths = {}
  for (const entry of entries) paths[entry.importPath] = [entry.file]
  return ts.createProgram({
    rootNames: entries.map((entry) => entry.file),
    options: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      allowJs: false,
      baseUrl: root,
      paths,
    },
  })
}
