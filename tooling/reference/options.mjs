import { commentOf, ts } from './source.mjs'

const MAX_TYPE = 90

function typeText(checker, symbol, decl) {
  const node =
    decl && (ts.isPropertySignature(decl) || ts.isPropertyDeclaration(decl)) ? decl.type : undefined
  const text = node ? node.getText() : checker.typeToString(checker.getTypeOfSymbol(symbol))
  const flat = text.replace(/\s+/g, ' ').replace(/^readonly /, '')
  return flat.length > MAX_TYPE ? `${flat.slice(0, MAX_TYPE - 1)}…` : flat
}

function defaultOf(symbol) {
  const tag = symbol.getJsDocTags().find((t) => t.name === 'default' || t.name === 'defaultValue')
  return tag ? ts.displayPartsToString(tag.text).replace(/\s+/g, ' ').trim() : undefined
}

function propertiesOf(checker, symbol) {
  const decl = symbol.declarations?.[0]
  if (!decl) return []
  const type = checker.getDeclaredTypeOfSymbol(symbol)
  return checker.getPropertiesOfType(type).map((prop) => {
    const propDecl = prop.declarations?.[0]
    return {
      name: prop.name,
      type: typeText(checker, prop, propDecl),
      optional: Boolean(prop.flags & ts.SymbolFlags.Optional),
      default: defaultOf(prop),
      doc: commentOf(checker, prop),
    }
  })
}

function optionSymbol(checker, exported) {
  if (!/Options$/.test(exported.name) || /^Resolved/.test(exported.name)) return undefined
  const symbol =
    exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
  return symbol.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias) ? symbol : undefined
}

function exportsOf(program, checker, entry) {
  const source = program.getSourceFile(entry.file)
  const moduleSymbol = source && checker.getSymbolAtLocation(source)
  return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []
}

/** Every exported `*Options` interface or type, with its properties. Resolved types are skipped. */
export function optionTypes(program, entries) {
  const checker = program.getTypeChecker()
  const seen = new Set()
  const out = []
  for (const entry of entries) {
    for (const exported of exportsOf(program, checker, entry)) {
      const symbol = optionSymbol(checker, exported)
      if (!symbol || seen.has(symbol)) continue
      seen.add(symbol)
      const properties = propertiesOf(checker, symbol)
      if (properties.length === 0) continue
      out.push({
        name: exported.name,
        importPath: entry.importPath,
        doc: commentOf(checker, symbol),
        properties,
      })
    }
  }
  return out
}
