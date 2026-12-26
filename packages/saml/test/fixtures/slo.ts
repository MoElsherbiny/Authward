import { createSign, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import type { FakeSamlIdp, KeyPair } from './idp'

const PROTOCOL = 'urn:oasis:names:tc:SAML:2.0:protocol'
const ASSERTION = 'urn:oasis:names:tc:SAML:2.0:assertion'
const RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'

/** What goes into a logout message. Leave out what should take the normal value. */
export interface LogoutInput {
  readonly destination: string
  readonly nameId?: string
  readonly sessionIndex?: string
  readonly issuer?: string
  /** Seconds ago the message was made. */
  readonly age?: number
  readonly key?: KeyPair
  readonly sign?: boolean
  readonly sigAlg?: string
  readonly relay?: string
}

const id = () => `_${randomBytes(16).toString('hex')}`
const at = (age = 0) => new Date(Date.now() - age * 1000).toISOString()

/** A logout request from the identity provider, as XML. */
export function logoutRequestXml(idp: FakeSamlIdp, input: LogoutInput): string {
  const index = input.sessionIndex
    ? `<samlp:SessionIndex>${input.sessionIndex}</samlp:SessionIndex>`
    : ''
  return `<samlp:LogoutRequest xmlns:samlp="${PROTOCOL}" xmlns:saml="${ASSERTION}" ID="${id()}" Version="2.0" IssueInstant="${at(input.age)}" Destination="${input.destination}"><saml:Issuer>${input.issuer ?? idp.entityId}</saml:Issuer><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${input.nameId ?? 'ada@acme.com'}</saml:NameID>${index}</samlp:LogoutRequest>`
}

/** The identity provider's answer to a logout request of the app, as XML. */
export function logoutResponseXml(
  idp: FakeSamlIdp,
  input: { destination: string; inResponseTo: string },
): string {
  return `<samlp:LogoutResponse xmlns:samlp="${PROTOCOL}" xmlns:saml="${ASSERTION}" ID="${id()}" Version="2.0" IssueInstant="${at()}" Destination="${input.destination}" InResponseTo="${input.inResponseTo}"><saml:Issuer>${idp.entityId}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status></samlp:LogoutResponse>`
}

/** The query of a message sent in a URL, signed as the Redirect binding asks. */
export function redirectQuery(
  idp: FakeSamlIdp,
  kind: 'SAMLRequest' | 'SAMLResponse',
  xml: string,
  input: Pick<LogoutInput, 'key' | 'sign' | 'sigAlg' | 'relay'> = {},
): string {
  const query = new URLSearchParams({ [kind]: deflateRawSync(xml).toString('base64') })
  if (input.relay) query.set('RelayState', input.relay)
  if (input.sign === false) return query.toString()
  const algorithm = input.sigAlg ?? RSA_SHA256
  query.set('SigAlg', algorithm)
  const signer = createSign(algorithm.endsWith('sha1') ? 'RSA-SHA1' : 'RSA-SHA256')
  const key = input.key ?? idp.key
  query.set('Signature', signer.update(query.toString()).sign(key.privateKey, 'base64'))
  return query.toString()
}

/** The XML of a message the app sent in a URL. */
export function messageIn(url: string, kind: 'SAMLRequest' | 'SAMLResponse'): string {
  const encoded = new URL(url).searchParams.get(kind) ?? ''
  return inflateRawSync(Buffer.from(encoded, 'base64')).toString('utf8')
}
