// Type-checks every TypeScript sample of the docs, READMEs and skills in one program, against
// the built packages. docs/TESTING.md says what a sample may leave out.
import { uniqueBlocks } from './sample-blocks.mjs'
import { sampleFiles } from './sample-files.mjs'
import { APP_FILE, sampleResolver } from './sample-resolver.mjs'
import { ts, visit } from './source.mjs'

/**
 * A name the sample takes from the reader's app, such as `db` or `showMessage`. TypeScript has a
 * code for the plain case, a near match, a shorthand property, a namespace, a test runner and Bun.
 */
const UNDECLARED = new Set([2304, 2552, 18004, 2503, 2593, 2868])
/** An app file such as `./db`. Any other module that can't be found is a mistake. */
const CANNOT_FIND_MODULE = 2307
/** `return` at the top level: the sample shows the body of a handler. */
const TOP_LEVEL_RETURN = 1108
/** An untyped parameter, fine only in a callback for something with no type itself. */
const UNTYPED_PARAMETER = new Set([7006, 7031])

const OPTIONS = {
  target: ts.ScriptTarget.ES2023,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  experimentalDecorators: true,
  types: ['node'],
}

const PRELUDE = ['auth.ts', 'auth-client.ts', 'expo-client.ts', 'globals.ts', 'shims.d.ts']
const PRELUDE_FILE = { near: [], client: 'auth-client.ts' }

function createHost(root, files) {
  const host = ts.createCompilerHost(OPTIONS)
  const resolve = sampleResolver(root, OPTIONS)
  const { fileExists, getSourceFile } = host
  host.fileExists = (path) => files.has(path) || fileExists(path)
  host.getSourceFile = (path, target, ...rest) => {
    const file = files.get(path)
    return file
      ? ts.createSourceFile(path, file.text, target, true)
      : getSourceFile(path, target, ...rest)
  }
  host.resolveModuleNameLiterals = (literals, containing, redirected, options) => {
    const isPrelude = containing.startsWith(prelude(root))
    const sample = files.get(containing) ?? (isPrelude ? PRELUDE_FILE : undefined)
    return literals.map(({ text }) => {
      if (!sample)
        return ts.resolveModuleName(text, containing, options, host, undefined, redirected)
      const linked = ['.ts', '.tsx'].find((extension) => files.has(text + extension))
      return linked
        ? { resolvedModule: { resolvedFileName: text + linked, extension: linked } }
        : { resolvedModule: resolve(text, sample) }
    })
  }
  return host
}

function prelude(root) {
  return `${root}/tooling/reference/samples/`
}

/** What gives a callback its type: the function it's handed to, or the variable's annotation. */
function typeSource(node) {
  if (ts.isCallExpression(node)) return node.expression
  return ts.isVariableDeclaration(node) ? node.type : undefined
}

/** Whether the diagnostic is in a callback for something with no type, such as `app`. */
function inUntypedCallback(diagnostic, checker) {
  let inside = false
  visit(diagnostic.file, (node) => {
    const source = typeSource(node)
    if (!source || source.end > diagnostic.start || node.end <= diagnostic.start) return
    if (checker.getTypeAtLocation(source).flags & ts.TypeFlags.Any) inside = true
  })
  return inside
}

function isTolerated(diagnostic, checker) {
  if (UNDECLARED.has(diagnostic.code) || diagnostic.code === TOP_LEVEL_RETURN) return true
  if (UNTYPED_PARAMETER.has(diagnostic.code)) return inUntypedCallback(diagnostic, checker)
  if (diagnostic.code !== CANNOT_FIND_MODULE) return false
  const text = diagnostic.file.text.slice(diagnostic.start, diagnostic.start + diagnostic.length)
  return APP_FILE.test(text.slice(1, -1))
}

function describe(diagnostic, block) {
  const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start)
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n    ')
  const at = block
    ? `${block.file}:${block.line + Math.min(line, block.code.split('\n').length - 1)}`
    : `${diagnostic.file.fileName}:${line + 1}`
  return `${at}: TS${diagnostic.code} ${message}`
}

function diagnosticsOf(program, name) {
  const source = program.getSourceFile(name)
  return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]
}

/**
 * Compiles the samples of a set of Markdown files.
 * @param {string} root The repository root, with built packages.
 * @param {{ file: string, text: string }[]} markdown
 * @returns {{ compiled: number, fragments: { file: string, line: number, reason: string }[], problems: string[] }}
 */
export function checkSamples(root, markdown) {
  const base = root.replaceAll('\\', '/')
  const blocks = uniqueBlocks(markdown)
  const fragments = blocks.filter((block) => block.fragment)
  const files = sampleFiles(
    base,
    blocks.filter((block) => !block.fragment),
  )
  const shared = PRELUDE.map((name) => prelude(base) + name)
  const program = ts.createProgram({
    rootNames: [...files.keys(), ...shared],
    options: OPTIONS,
    host: createHost(base, files),
  })
  const checker = program.getTypeChecker()
  const problems = [
    ...fragments
      .filter((block) => !block.reason)
      .map((block) => `${block.file}:${block.line}: a fragment needs a reason in parentheses`),
    ...shared.flatMap((name) => diagnosticsOf(program, name).map((item) => describe(item))),
    ...[...files].flatMap(([name, { block }]) =>
      diagnosticsOf(program, name)
        .filter((item) => !isTolerated(item, checker))
        .map((item) => describe(item, block)),
    ),
  ]
  return { compiled: files.size, fragments, problems }
}
