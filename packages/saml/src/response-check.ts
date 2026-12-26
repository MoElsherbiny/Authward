import { Buffer } from 'node:buffer'
import { samlError } from './errors'
import { parseXml, walkElements, type XmlNode } from './message'

const DSIG = 'http://www.w3.org/2000/09/xmldsig#'

/** Asymmetric SHA-256+ XMLDSig signature algorithms permitted on SAML messages. */
const STRONG_SIGNATURES: ReadonlySet<string> = new Set([
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512',
  'http://www.w3.org/2007/05/xmldsig-more#sha256-rsa-MGF1',
  'http://www.w3.org/2007/05/xmldsig-more#sha384-rsa-MGF1',
  'http://www.w3.org/2007/05/xmldsig-more#sha512-rsa-MGF1',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha384',
  'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha512',
  'http://www.w3.org/2021/04/xmldsig-more#eddsa-ed25519',
])

/** SHA-256+ XMLDSig digest algorithms permitted on SAML references. */
const STRONG_DIGESTS: ReadonlySet<string> = new Set([
  'http://www.w3.org/2001/04/xmlenc#sha256',
  'http://www.w3.org/2001/04/xmldsig-more#sha384',
  'http://www.w3.org/2001/04/xmlenc#sha512',
])

function checkElement(el: XmlNode): void {
  if (el.localName === 'EncryptedAssertion' || el.localName === 'EncryptedID')
    throw samlError('SAML_INVALID_RESPONSE')
  if (el.namespaceURI !== DSIG) return
  if (el.localName === 'SignatureMethod') {
    const alg = el.getAttribute('Algorithm')
    if (!alg || !STRONG_SIGNATURES.has(alg)) throw samlError('SAML_INVALID_RESPONSE')
  }
  if (el.localName === 'DigestMethod') {
    const alg = el.getAttribute('Algorithm')
    if (!alg || !STRONG_DIGESTS.has(alg)) throw samlError('SAML_INVALID_RESPONSE')
  }
}

/**
 * Parses incoming SAML XML via `@xmldom/xmldom` before signature verification and rejects:
 * - invalid base64 or malformed XML / DOCTYPE / ENTITY declarations;
 * - any `<ds:SignatureMethod>` or `<ds:DigestMethod>` outside the SHA-256+ allowlist
 *   (XML character entities are decoded by the parser before matching);
 * - any `<EncryptedAssertion>` or `<EncryptedID>` element under any prefix or namespace.
 * @throws AuthwardError SAML_INVALID_RESPONSE
 */
export function refuseUnsafeResponse(samlResponse: string): void {
  const compact = samlResponse.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) throw samlError('SAML_INVALID_RESPONSE')
  const xml = Buffer.from(compact, 'base64').toString('utf8')
  const root = parseXml(xml, 'SAML_INVALID_RESPONSE')
  walkElements(root, checkElement)
}
