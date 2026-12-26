import { wrappedEvents } from './event-wrappers.mjs'
import { docOf, nameOf, packageOf, parse, stringOf, ts, visit } from './source.mjs'

const CODE = /^[A-Z][A-Z0-9_]+$/
const EVENT = /^[a-z]+(-[a-z]+)*(\.[a-z]+(-[a-z]+)*)?$/

function objectEntries(node) {
  const out = []
  for (const prop of node.properties) {
    if (!ts.isPropertyAssignment(prop)) continue
    const key = nameOf(prop)
    if (key) out.push([key, prop.initializer])
  }
  return out
}

function numberOf(node) {
  return node && ts.isNumericLiteral(node) ? Number(node.text) : undefined
}

function propertyOf(object, key) {
  if (!object || !ts.isObjectLiteralExpression(object)) return undefined
  return objectEntries(object).find(([name]) => name === key)?.[1]
}

function calleeName(call) {
  const expr = call.expression
  if (ts.isIdentifier(expr)) return expr.text
  return ts.isPropertyAccessExpression(expr) ? expr.name.text : ''
}

function objectInitializer(node) {
  if (!ts.isVariableDeclaration(node) || !node.initializer) return undefined
  let init = node.initializer
  while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression
  return ts.isObjectLiteralExpression(init) ? init : undefined
}

// A code-to-message record, skipping translation tables whose values are keys like `errors.x`.
function isMessageRecord(entries) {
  return (
    entries.length > 0 &&
    entries.every(([key, value]) => CODE.test(key) && stringOf(value) !== undefined)
  )
}

// `const X_ERROR_CODES = { CODE: 400 }` and the code-to-message records beside it.
function codeTables(node, pkg, codes, messages) {
  const init = objectInitializer(node)
  if (!init) return
  const entries = objectEntries(init)
  if (/ERROR_CODES$/.test(nameOf(node) ?? '')) {
    for (const [code, value] of entries) {
      const status = numberOf(value)
      if (CODE.test(code) && status)
        codes.set(code, {
          code,
          status,
          pkg,
          doc: docOf(value) || undefined,
          message: codes.get(code)?.message,
        })
    }
    return
  }
  if (!isMessageRecord(entries)) return
  for (const [code, value] of entries) {
    const text = stringOf(value)
    if (!/^[a-z]+\.[a-zA-Z.]+$/.test(text)) messages.set(`${pkg}:${code}`, text)
  }
}

// A message, with each `${...}` part of a template shown as `…`.
function messageOf(node) {
  if (!node || !ts.isTemplateExpression(node)) return stringOf(node)
  return node.head.text + node.templateSpans.map((span) => `…${span.literal.text}`).join('')
}

// `new AuthwardError('CODE', { status, message })` outside any table.
function directError(node, pkg, codes) {
  if (!ts.isNewExpression(node) || node.expression.getText() !== 'AuthwardError') return
  const code = stringOf(node.arguments?.[0])
  if (!code || !CODE.test(code) || codes.has(code)) return
  const options = node.arguments?.[1]
  const status = numberOf(propertyOf(options, 'status'))
  if (!status) return
  codes.set(code, { code, status, pkg, message: messageOf(propertyOf(options, 'message')) })
}

function emittedType(node, events, pkg) {
  if (!ts.isCallExpression(node) || !/emit|event/i.test(calleeName(node))) return
  for (const arg of node.arguments) {
    const type = stringOf(propertyOf(arg, 'type'))
    if (type && EVENT.test(type) && !events.has(type)) events.set(type, pkg)
  }
}

// The AuthEventType union, or a `type: 'scim.user-deactivated' | 'scim.user-removed'` parameter
// that is passed on to emitEvent.
function unionTypes(node, events, pkg) {
  if (!node.type || !ts.isUnionTypeNode(node.type)) return
  const core = ts.isTypeAliasDeclaration(node) && node.name.text === 'AuthEventType'
  const field = (ts.isPropertySignature(node) || ts.isParameter(node)) && nameOf(node) === 'type'
  if (!core && !field) return
  const members = node.type.types.map((m) =>
    ts.isLiteralTypeNode(m) ? stringOf(m.literal) : undefined,
  )
  const eventLike = members.every((type) => type?.includes('.') && EVENT.test(type))
  if (!core && !eventLike) return
  for (const type of members) if (type && !events.has(type)) events.set(type, pkg)
}

// `emitEvent(ctx, { type: 'user.created' })` and event-type unions.
function eventTypes(node, pkg, events) {
  emittedType(node, events, pkg)
  unionTypes(node, events, pkg)
}

// The `auth.api` name: the property or variable that holds the endpoint.
function apiKeyOf(node) {
  const owner = node.parent
  if (ts.isPropertyAssignment(owner)) return nameOf(owner)
  if (!ts.isVariableDeclaration(owner)) return undefined
  const indexed =
    owner.type && ts.isIndexedAccessTypeNode(owner.type) ? owner.type.indexType : undefined
  const literal = indexed && ts.isLiteralTypeNode(indexed) ? stringOf(indexed.literal) : undefined
  return literal ?? nameOf(owner)
}

function endpointOf(node, pkg, file, endpoints) {
  if (!ts.isCallExpression(node) || calleeName(node) !== 'createEndpoint') return
  const path = stringOf(node.arguments[0])
  const config = node.arguments[1]
  const method = stringOf(propertyOf(config, 'method'))
  if (!path || !method) return
  const serverOnly = propertyOf(config, 'serverOnly')?.kind === ts.SyntaxKind.TrueKeyword
  endpoints.push({
    path,
    method,
    pkg,
    file,
    serverOnly,
    key: apiKeyOf(node),
    doc: endpointDoc(docOf(node)),
  })
}

// A builder's doc reads "Builds `GET /x`, which does y." The reference wants "Does y."
export function endpointDoc(doc) {
  const match = /^Builds `[A-Z]+ [^`]+`(?:, which |, where |: )([\s\S]*)$/.exec(doc)
  return match ? match[1].charAt(0).toUpperCase() + match[1].slice(1) : doc
}

// `{ purgeExpired: purgeExpiredData }` puts an endpoint on `auth.api` under another name.
// Records each renaming, and each name kept as a shorthand, so the key is the one people call.
function apiNames(node, renamed, kept) {
  if (ts.isShorthandPropertyAssignment(node)) kept.add(node.name.text)
  if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.initializer)) {
    const key = nameOf(node)
    if (key && key !== node.initializer.text) renamed.set(node.initializer.text, key)
  }
}

function applyRenames(endpoints, renamed, kept) {
  for (const endpoint of endpoints) {
    const alias = endpoint.key && !kept.has(endpoint.key) ? renamed.get(endpoint.key) : undefined
    if (alias) endpoint.key = alias
  }
}

/** Error codes, event types and endpoints found in the package sources. */
export function extract(sources) {
  const renamed = new Map()
  const kept = new Set()
  const codes = new Map()
  const messages = new Map()
  const events = new Map()
  const endpoints = []
  const files = sources.map(({ file, text }) => ({
    file,
    pkg: packageOf(file),
    source: parse(file, text),
  }))
  for (const { file, pkg, source } of files) {
    visit(source, (node) => {
      codeTables(node, pkg, codes, messages)
      eventTypes(node, pkg, events)
      endpointOf(node, pkg, file, endpoints)
      apiNames(node, renamed, kept)
    })
    visit(source, (node) => directError(node, pkg, codes))
  }
  for (const [type, pkg] of wrappedEvents(files)) if (!events.has(type)) events.set(type, pkg)
  applyRenames(endpoints, renamed, kept)
  for (const entry of codes.values()) entry.message ??= messages.get(`${entry.pkg}:${entry.code}`)
  return {
    codes: [...codes.values()].sort((a, b) => (a.code < b.code ? -1 : 1)),
    events: [...events]
      .map(([type, pkg]) => ({ type, pkg }))
      .sort((a, b) => (a.type < b.type ? -1 : 1)),
    endpoints: endpoints.sort((a, b) =>
      a.path === b.path ? (a.method < b.method ? -1 : 1) : a.path < b.path ? -1 : 1,
    ),
  }
}
