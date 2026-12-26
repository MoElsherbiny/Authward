import { readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { commentOf, firstParagraph, ts } from './source.mjs'

const KINDS = [
  [ts.SymbolFlags.Class, 'class'],
  [ts.SymbolFlags.Function, 'function'],
  [ts.SymbolFlags.Interface, 'interface'],
  [ts.SymbolFlags.TypeAlias, 'type'],
  [ts.SymbolFlags.Enum, 'enum'],
  [ts.SymbolFlags.Variable, 'const'],
]

function resolve(checker, symbol) {
  if (!(symbol.flags & ts.SymbolFlags.Alias)) return symbol
  try {
    return checker.getAliasedSymbol(symbol)
  } catch {
    return symbol
  }
}

function kindOf(symbol) {
  for (const [flag, kind] of KINDS) if (symbol.flags & flag) return kind
  return 'value'
}

function docOf(checker, symbol) {
  const own = commentOf(checker, symbol)
  if (own) return own
  const decl = symbol.declarations?.[0]
  if (decl && symbol.flags & ts.SymbolFlags.Function) {
    const signature = checker.getSignatureFromDeclaration(decl)
    if (signature) return commentOf(checker, signature)
  }
  return ''
}

// A Svelte component's doc is its `<!-- @component -->` comment, which TypeScript can't read.
function componentDoc(exported) {
  const decl = exported.declarations?.[0]
  const from = decl && ts.isExportSpecifier(decl) ? decl.parent.parent.moduleSpecifier : undefined
  if (!from || !ts.isStringLiteral(from) || !from.text.endsWith('.svelte')) return null
  const file = join(dirname(decl.getSourceFile().fileName), from.text)
  const match = /^<!-- @component\s+([\s\S]*?)-->/.exec(readFileSync(file, 'utf8'))
  return firstParagraph(match?.[1] ?? '')
}

function packageOfFile(root, file) {
  const path = relative(root, file).split(sep).join('/')
  const match = /^packages\/([^/]+)\//.exec(path)
  return match ? match[1] : null
}

function describeExport(root, checker, entry, exported) {
  const symbol = resolve(checker, exported)
  const decl = symbol.declarations?.[0]
  const home = decl ? packageOfFile(root, decl.getSourceFile().fileName) : null
  const component = componentDoc(exported)
  return {
    name: exported.name,
    kind: component === null ? kindOf(symbol) : 'component',
    doc: component ?? docOf(checker, symbol),
    from: home && home !== entry.pkg ? `@authward/${home}` : undefined,
  }
}

/** Every export of every entry point, with its kind and first JSDoc paragraph. */
export function publicApi(root, program, entries) {
  const checker = program.getTypeChecker()
  const modules = []
  for (const entry of entries) {
    const source = program.getSourceFile(entry.file)
    const moduleSymbol = source && checker.getSymbolAtLocation(source)
    if (!moduleSymbol) continue
    const exports = checker
      .getExportsOfModule(moduleSymbol)
      .map((exported) => describeExport(root, checker, entry, exported))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    modules.push({ pkg: entry.pkg, importPath: entry.importPath, exports })
  }
  return modules
}
