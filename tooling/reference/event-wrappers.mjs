import { dirname } from 'node:path'
import { nameOf, stringOf, ts, visit } from './source.mjs'

const isFunction = (node) =>
  ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)

const functionName = (node) =>
  nameOf(node) ?? (ts.isVariableDeclaration(node.parent) ? nameOf(node.parent) : undefined)

/** The functions around a node, from the inside out. */
function* enclosing(node) {
  for (let at = node.parent; at; at = at.parent) if (isFunction(at)) yield at
}

const paramIndex = (fn, name) => fn.parameters.findIndex((param) => nameOf(param) === name)

// Every function that puts its own parameter after a fixed prefix, as in
// `emitEvent(ctx, { type: `admin.${type}` })`.
function directWrapper(node, dir) {
  if (!ts.isPropertyAssignment(node) || nameOf(node) !== 'type') return undefined
  const value = node.initializer
  if (!ts.isTemplateExpression(value) || value.templateSpans.length !== 1) return undefined
  const [span] = value.templateSpans
  if (!/^[a-z-]+\.$/.test(value.head.text) || span.literal.text) return undefined
  return passedOn(node, span.expression, dir, value.head.text)
}

// The function whose parameter this expression is, as a wrapper with that prefix.
function passedOn(node, expression, dir, prefix) {
  if (!ts.isIdentifier(expression)) return undefined
  for (const fn of enclosing(node)) {
    const index = paramIndex(fn, expression.text)
    const name = functionName(fn)
    if (index >= 0 && name) return { dir, name, index, prefix }
  }
  return undefined
}

/** The texts an argument can be: a string, or either side of `a ? 'x' : 'y'`. */
function textsOf(node) {
  if (!node) return []
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].flatMap(textsOf)
  const text = stringOf(node)
  return text === undefined ? [] : [text]
}

/**
 * Event types that a helper builds from a prefix, such as `audit(ctx, 'user-banned', ...)` for
 * `admin.user-banned`. A helper is matched by its name within its own folder, and one that hands
 * its parameter to another helper counts too. `files` are parsed sources with their package.
 */
export function wrappedEvents(files) {
  const wrappers = []
  const events = new Map()
  const add = (found) => {
    const known = wrappers.some((w) => w.dir === found.dir && w.name === found.name)
    if (!known) wrappers.push(found)
  }
  for (const { file, source } of files)
    visit(source, (node) => {
      const found = directWrapper(node, dirname(file))
      if (found) add(found)
    })
  // The list grows while it is read, so helpers of helpers are followed as well.
  for (const wrapper of wrappers)
    for (const { file, source, pkg } of files) {
      if (dirname(file) !== wrapper.dir) continue
      visit(source, (node) => {
        if (!ts.isCallExpression(node) || node.expression.getText() !== wrapper.name) return
        const argument = node.arguments[wrapper.index]
        for (const text of textsOf(argument)) events.set(wrapper.prefix + text, pkg)
        const outer = argument && passedOn(node, argument, wrapper.dir, wrapper.prefix)
        if (outer) add(outer)
      })
    }
  return events
}
