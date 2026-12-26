import { inflateRawSync } from 'node:zlib'
import { DOMParser } from '@xmldom/xmldom'
import type { SamlErrorCode } from './errors'
import { samlError } from './errors'

const ASSERTION = 'urn:oasis:names:tc:SAML:2.0:assertion'
const PROTOCOL = 'urn:oasis:names:tc:SAML:2.0:protocol'
const DSIG = 'http://www.w3.org/2000/09/xmldsig#'
const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer'
/** Logout messages are small. A larger one is an attempt to use up memory. */
const MAX_INFLATED = 256 * 1024

type Find = (ns: string, name: string) => ArrayLike<XmlNode>

/** The parts of an XML element this package reads. */
export interface XmlNode {
  readonly nodeType: number
  readonly localName: string | null
  readonly namespaceURI: string | null
  readonly textContent: string | null
  readonly parentNode: XmlNode | null
  readonly childNodes: ArrayLike<XmlNode> | null
  getAttribute(name: string): string | null
  hasAttribute(name: string): boolean
  getElementsByTagNameNS: Find
}

/** Direct child elements of `parent` matching namespace and local name. */
export function directChildren(parent: XmlNode, ns: string, localName: string): XmlNode[] {
  const out: XmlNode[] = []
  const nodes = parent.childNodes
  if (!nodes) return out
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i]
    if (child && child.nodeType === 1 && child.namespaceURI === ns && child.localName === localName)
      out.push(child)
  }
  return out
}

/** Visits `node` and every descendant element node in document order. */
export function walkElements(node: XmlNode, visit: (element: XmlNode) => void): void {
  if (node.nodeType === 1) visit(node)
  const nodes = node.childNodes
  if (!nodes) return
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i]
    if (child) walkElements(child, visit)
  }
}

/**
 * Parses XML from outside. A DOCTYPE can declare entities, which SAML never needs, so it is
 * refused outright, and so is anything the parser complains about.
 * @throws AuthwardError with the given code
 */
export function parseXml(xml: string, code: SamlErrorCode): XmlNode {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw samlError(code)
  let failed = false
  let doc: { documentElement: XmlNode | null } | undefined
  try {
    doc = new DOMParser({
      errorHandler: (level: string) => {
        if (level !== 'warning') failed = true
      },
    }).parseFromString(xml, 'text/xml') as unknown as { documentElement: XmlNode | null }
  } catch {
    // The parser throws on some broken input: that is broken XML, not a server error.
    failed = true
  }
  if (failed || !doc?.documentElement) throw samlError(code)
  return doc.documentElement
}

/** Compares two endpoint URLs. The case of the host doesn't count; the path does. */
export function sameUrl(received: string | null, expected: string): boolean {
  if (!received) return false
  try {
    return new URL(received).href === new URL(expected).href
  } catch {
    return false
  }
}

/**
 * Checks where a response says it was sent. A response for another endpoint is refused, and a
 * signed one must name this endpoint, as the bindings require.
 */
export function isAddressedTo(root: XmlNode, endpoint: string): boolean {
  const destination = root.getAttribute('Destination')
  if (destination) return sameUrl(destination, endpoint)
  return directChildren(root, DSIG, 'Signature').length === 0
}

function confirmationHolds(
  item: XmlNode,
  endpoint: string,
  now: number,
  skewMs: number,
  expectedInResponseTo: string | undefined,
): boolean {
  if (item.getAttribute('Method') !== BEARER) return false
  const confirmations = directChildren(item, ASSERTION, 'SubjectConfirmationData')
  const [data] = confirmations
  if (confirmations.length !== 1 || !data || !sameUrl(data.getAttribute('Recipient'), endpoint))
    return false
  if (
    expectedInResponseTo !== undefined &&
    data.getAttribute('InResponseTo') !== expectedInResponseTo
  )
    return false
  if (data.hasAttribute('NotBefore')) {
    const from = Date.parse(data.getAttribute('NotBefore') ?? '')
    if (!Number.isFinite(from) || now + skewMs < from) return false
  }
  const until = Date.parse(data.getAttribute('NotOnOrAfter') ?? '')
  return Number.isFinite(until) && now - skewMs < until
}

/**
 * Whether a checked assertion was made for this endpoint: one direct bearer confirmation under
 * `<Subject>` must name it as the `Recipient`, match the validated `InResponseTo` when present,
 * honor `NotBefore` when present, and carry a valid `NotOnOrAfter` (SAML profiles §4.1.4.3).
 */
export function isDeliveredTo(
  assertionXml: string,
  endpoint: string,
  now: number,
  skewMs: number,
  expectedInResponseTo?: string,
): boolean {
  const root = parseXml(assertionXml, 'SAML_INVALID_RESPONSE')
  if (root.namespaceURI !== ASSERTION || root.localName !== 'Assertion') return false
  const subjects = directChildren(root, ASSERTION, 'Subject')
  const [subject] = subjects
  if (subjects.length !== 1 || !subject) return false
  return directChildren(subject, ASSERTION, 'SubjectConfirmation').some((item) =>
    confirmationHolds(item, endpoint, now, skewMs, expectedInResponseTo),
  )
}

/** Whether a checked assertion has this attribute, even with no value in it. */
export function hasAttribute(assertionXml: string | undefined, name: string): boolean {
  if (!assertionXml) return false
  const root = parseXml(assertionXml, 'SAML_INVALID_RESPONSE')
  return Array.from(root.getElementsByTagNameNS(ASSERTION, 'Attribute')).some(
    (attribute) => attribute.getAttribute('Name') === name,
  )
}

/** The XML of a message sent in a URL. */
export function inflateMessage(encoded: string): string {
  try {
    return inflateRawSync(Buffer.from(encoded, 'base64'), {
      maxOutputLength: MAX_INFLATED,
    }).toString('utf8')
  } catch {
    throw samlError('SAML_INVALID_LOGOUT')
  }
}

/** What a logout message says about itself. Trust it only once its signature is checked. */
export interface LogoutMessage {
  readonly kind: 'LogoutRequest' | 'LogoutResponse'
  readonly id: string
  readonly destination: string | null
  readonly issuedAt: number
  readonly sessionIndexes: readonly string[]
}

/**
 * Reads a verified logout message. Only direct child `<SessionIndex>` elements of the root
 * `<LogoutRequest>` are accepted, ignoring anything nested inside `<ds:Signature>` or elsewhere.
 */
export function readLogoutMessage(xml: string): LogoutMessage {
  const root = parseXml(xml, 'SAML_INVALID_LOGOUT')
  const kind = root.localName
  const id = root.getAttribute('ID')
  if (root.namespaceURI !== PROTOCOL || !id) throw samlError('SAML_INVALID_LOGOUT')
  if (kind !== 'LogoutRequest' && kind !== 'LogoutResponse') throw samlError('SAML_INVALID_LOGOUT')
  return {
    kind,
    id,
    destination: root.getAttribute('Destination'),
    issuedAt: Date.parse(root.getAttribute('IssueInstant') ?? ''),
    sessionIndexes:
      kind === 'LogoutRequest'
        ? directChildren(root, PROTOCOL, 'SessionIndex').flatMap(
            (item) => item.textContent?.trim() || [],
          )
        : [],
  }
}
