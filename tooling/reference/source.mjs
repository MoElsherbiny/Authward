import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'

/** Source files of every package, without tests, declarations or generated code. */
export function packageSources(root) {
  const files = []
  const packagesDir = join(root, 'packages')
  for (const name of readdirSync(packagesDir).sort()) {
    const src = join(packagesDir, name, 'src')
    if (statSync(src, { throwIfNoEntry: false })?.isDirectory()) walk(src, files)
  }
  return files.map((file) => ({
    file: relative(root, file).split(sep).join('/'),
    text: readFileSync(file, 'utf8'),
  }))
}

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, out)
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|d)\.tsx?$/.test(entry.name))
      out.push(path)
  }
}

/** The package name for a path such as `packages/plugins/src/x.ts`. */
export function packageOf(file) {
  return `@authward/${file.split('/')[1]}`
}

/** Parses TypeScript source text. */
export function parse(file, text) {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
}

/** Visits every node below `node`. */
export function visit(node, fn) {
  fn(node)
  ts.forEachChild(node, (child) => visit(child, fn))
}

function tagText(comment) {
  return typeof comment === 'string' ? comment : (ts.getTextOfJSDocComment(comment) ?? '')
}

function ownDoc(node) {
  const last = ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc).at(-1)
  if (!last?.comment) return ''
  const parts = [tagText(last.comment)]
  for (const tag of last.tags ?? []) {
    const text = tagText(tag.comment)
    if (!text.startsWith('/')) break
    parts.push(`@${tag.tagName.text}${text}`)
  }
  return firstParagraph(parts.filter(Boolean).join(' '))
}

/**
 * Joins a symbol or signature's JSDoc comment with any npm scoped package names (`@scope/pkg`)
 * that TypeScript's JSDoc parser split off as unknown tags whose text begins with `/`.
 */
export function commentOf(checker, target) {
  const parts = [ts.displayPartsToString(target.getDocumentationComment(checker))]
  for (const tag of target.getJsDocTags()) {
    const text = ts.displayPartsToString(tag.text)
    if (!text.startsWith('/')) break
    parts.push(`@${tag.name}${text}`)
  }
  return firstParagraph(parts.filter(Boolean).join(' '))
}

function stopsSearch(node) {
  return ts.isStatement(node) || ts.isPropertyAssignment(node) || ts.isPropertySignature(node)
}

/** The first paragraph of the JSDoc on `node` or its nearest statement, as one line. */
export function docOf(node) {
  for (let current = node; current; current = current.parent) {
    const doc = ownDoc(current)
    if (doc) return doc
    // `return createEndpoint(...)` takes the doc of the function that builds it.
    const fn = ts.isReturnStatement(current)
      ? ts.findAncestor(current, ts.isFunctionLike)
      : undefined
    if (fn) return ownDoc(ts.isFunctionDeclaration(fn) ? fn : fn.parent)
    if (stopsSearch(current)) return ''
  }
  return ''
}

/**
 * The first paragraph of a doc comment, as one line. `{@link name}` becomes `` `name` ``,
 * and `{@link name | text}` becomes the text.
 */
export function firstParagraph(text) {
  return text
    .split(/\n\s*\n/)[0]
    .replace(/\{@link(?:code|plain)?\s+([^}\s|]+)\s*(?:\|\s*([^}]+?)\s*)?\}/g, (_, name, label) =>
      label ? label : `\`${name}\``,
    )
    .replace(/\s+/g, ' ')
    .trim()
}

/** The text of a string literal node, or undefined. */
export function stringOf(node) {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined
}

/** The name of a property, method or variable declaration. */
export function nameOf(node) {
  const name = node?.name
  if (!name) return undefined
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined
}

export { ts }
