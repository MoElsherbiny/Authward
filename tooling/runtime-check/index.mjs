import { builtinModules } from 'node:module'
import ts from 'typescript'

const BUILTINS = new Set(builtinModules)
/** Globals that exist in Node but not in browsers, Deno without compat, or edge runtimes. */
const NODE_GLOBALS = new Set(['Buffer', 'process', '__dirname', '__filename', 'require', 'module'])
const K = ts.SyntaxKind

/** True for `node:fs`, `fs`, `fs/promises` and the like. */
export function isNodeModule(specifier) {
  return (
    specifier.startsWith('node:') ||
    BUILTINS.has(specifier) ||
    BUILTINS.has(specifier.split('/')[0])
  )
}

/**
 * Lists the Node-only things one built JavaScript file uses: imports of Node's own modules and
 * Node's globals. Comments and strings are skipped, and `x.process` or `{ process: 1 }` are
 * property names, not the global.
 * @returns findings such as `import "node:fs"` or `global Buffer`, with their line numbers
 */
export function findNodeOnly(source) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    source,
  )
  const findings = []
  const tokens = []
  for (let kind = scanner.scan(); kind !== K.EndOfFileToken; kind = scanner.scan()) {
    tokens.push({ kind, text: scanner.getTokenText(), pos: scanner.getTokenStart() })
  }
  const line = (pos) => source.slice(0, pos).split('\n').length
  tokens.forEach((token, index) => {
    const before = tokens[index - 1]
    const after = tokens[index + 1]
    if (token.kind === K.StringLiteral && isModulePosition(tokens, index)) {
      const specifier = token.text.slice(1, -1)
      if (isNodeModule(specifier))
        findings.push({ line: line(token.pos), what: `import "${specifier}"` })
      return
    }
    if (!isName(token.kind) || !NODE_GLOBALS.has(token.text)) return
    const property = before?.kind === K.DotToken || before?.kind === K.QuestionDotToken
    const key =
      after?.kind === K.ColonToken &&
      (before?.kind === K.OpenBraceToken || before?.kind === K.CommaToken)
    const guarded = before?.kind === K.TypeOfKeyword
    if (!property && !key && !guarded)
      findings.push({ line: line(token.pos), what: `global ${token.text}` })
  })
  return findings
}

/** A string right after `from`, `import`, `import(` or `require(`. */
function isModulePosition(tokens, index) {
  const one = tokens[index - 1]
  const two = tokens[index - 2]
  if (one?.kind === K.FromKeyword || one?.kind === K.ImportKeyword) return true
  if (one?.kind !== K.OpenParenToken) return false
  return two?.kind === K.ImportKeyword || two?.text === 'require'
}

/** Identifiers, and words such as `require` and `module` that the scanner reads as keywords. */
function isName(kind) {
  return kind === K.Identifier || (kind >= K.FirstKeyword && kind <= K.LastKeyword)
}

const SVELTE_SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi

/**
 * Finds Node-only imports and globals inside `<script>` blocks of a Svelte component while
 * preserving original line numbers and ignoring template markup prose.
 */
export function findNodeOnlyInSvelte(source) {
  let cursor = 0
  let masked = ''
  for (const match of source.matchAll(SVELTE_SCRIPT)) {
    const openEnd = source.indexOf('>', match.index) + 1
    const body = match[1] ?? ''
    masked += source.slice(cursor, openEnd).replace(/[^\n]/g, ' ')
    masked += body
    cursor = openEnd + body.length
  }
  masked += source.slice(cursor).replace(/[^\n]/g, ' ')
  return findNodeOnly(masked)
}
