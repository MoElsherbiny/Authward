// Gives a sample the names it uses but doesn't declare, as a guide does when it shows one part of
// a file: exports of `@authward/*` packages, and values an earlier sample on the page declared.
import { ts, visit } from './source.mjs'

function isReference(node) {
  const { parent } = node
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node
  if (ts.isQualifiedName(parent)) return parent.left === node
  if (ts.isJsxAttribute(parent)) return false
  if (ts.isShorthandPropertyAssignment(parent)) return true
  // `name:` in an object, a type or a pattern, and the name of any declaration.
  return parent.name !== node && parent.propertyName !== node
}

function isDeclaration(node) {
  const { parent } = node
  return (
    parent.name === node &&
    (ts.isVariableDeclaration(parent) ||
      ts.isBindingElement(parent) ||
      ts.isParameter(parent) ||
      ts.isFunctionLike(parent) ||
      ts.isClassLike(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent) ||
      ts.isTypeParameterDeclaration(parent))
  )
}

/**
 * The names a sample uses but never declares, and whether each is used as a value.
 * @returns {{ name: string, asValue: boolean }[]}
 */
export function missingNames(source) {
  const used = new Map()
  const declared = new Set()
  visit(source, (node) => {
    if (!ts.isIdentifier(node)) return
    if (isDeclaration(node)) declared.add(node.text)
    else if (isReference(node))
      used.set(node.text, used.get(node.text) || !ts.isPartOfTypeNode(node))
  })
  return [...used]
    .filter(([name]) => !declared.has(name))
    .map(([name, asValue]) => ({ name, asValue }))
}

/** Where each name a sample imports from `@authward/*` comes from. */
export function authwardImports(source) {
  const found = new Map()
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue
    const path = node.moduleSpecifier.text.replace(/^(npm|jsr):/, '')
    if (!path.startsWith('@authward/')) continue
    const names = node.importClause?.namedBindings
    if (!(names && ts.isNamedImports(names))) {
      found.set('', path)
      continue
    }
    for (const item of names.elements) found.set((item.propertyName ?? item.name).text, path)
  }
  return found
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap((item) => (ts.isBindingElement(item) ? bindingNames(item.name) : []))
}

function isNamedDeclaration(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node)
  )
}

/** Names a sample declares at the top level: all of them, and those it doesn't export itself. */
export function topLevelNames(source) {
  const all = []
  const local = []
  for (const node of source.statements) {
    const names = ts.isVariableStatement(node)
      ? node.declarationList.declarations.flatMap((item) => bindingNames(item.name))
      : isNamedDeclaration(node)
        ? [node.name?.text ?? []].flat()
        : []
    all.push(...names)
    const exported = ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!exported) local.push(...names)
  }
  return { all, local: [...new Set(local)] }
}

/**
 * Functions generic over their options. TypeScript lets an unknown option through there, so a
 * sample's options get a `satisfies` with the plain type, which refuses it.
 */
const OPTION_TYPES = {
  createAuth: "import('@authward/core').AuthOptions",
  createTestAuth: "import('@authward/test-utils/app').TestAuthOptions",
  jwt: "import('@authward/jwt').JwtOptions",
}

function setsDatabase(property) {
  return ts.isSpreadAssignment(property) || property.name?.text === 'database'
}

/**
 * Text to insert into a sample, last position first: the check on options above, and a `database`
 * for each `createAuth({ plugins })` without one, which is how the docs show a single option.
 * @returns {{ at: number, text: string }[]}
 */
export function optionEdits(source) {
  const edits = []
  visit(source, (node) => {
    if (!ts.isCallExpression(node)) return
    const callee = node.expression.getText(source)
    const [options] = node.arguments
    if (!Object.hasOwn(OPTION_TYPES, callee)) return
    if (!options || !ts.isObjectLiteralExpression(options)) return
    edits.push({ at: options.end, text: ` satisfies ${OPTION_TYPES[callee]}` })
    if (callee === 'createAuth' && !options.properties.some(setsDatabase))
      edits.push({ at: options.getStart(source) + 1, text: ' database: sampleDatabase,' })
  })
  return edits.sort((a, b) => b.at - a.at)
}
