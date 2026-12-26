import { normalizeCertificates } from './certificates'
import { samlError } from './errors'
import { parseXml, type XmlNode } from './message'

const MD = 'urn:oasis:names:tc:SAML:2.0:metadata'
const DS = 'http://www.w3.org/2000/09/xmldsig#'
const REDIRECT = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect'
const POST = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST'

/** The connection fields read from an identity provider's metadata. */
export interface ParsedMetadata {
  readonly idpEntityId: string
  readonly idpSsoUrl: string
  readonly idpCertificates: string[]
  readonly idpSsoBinding: 'redirect' | 'post'
  /** The identity provider wants signed requests (`WantAuthnRequestsSigned`). */
  readonly signRequests: boolean
  /** Its HTTP-Redirect single logout URL, or `null`. */
  readonly idpSloUrl: string | null
}

function entityOf(root: XmlNode): XmlNode {
  const entities = root.getElementsByTagNameNS(MD, 'EntityDescriptor')
  const entity = entities.length > 0 ? entities[0] : root
  if (!entity || entities.length > 1) throw samlError('SAML_INVALID_METADATA')
  return entity
}

function signingCertificates(idp: XmlNode): string[] {
  const out: string[] = []
  const keys = idp.getElementsByTagNameNS(MD, 'KeyDescriptor')
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]
    const use = key?.getAttribute('use')
    if (!key || (use && use !== 'signing')) continue
    const certs = key.getElementsByTagNameNS(DS, 'X509Certificate')
    for (let at = 0; at < certs.length; at++) {
      const text = certs[at]?.textContent?.trim()
      if (text) out.push(text)
    }
  }
  return out.slice(0, 4)
}

type Binding = 'redirect' | 'post'
const BINDINGS: readonly (readonly [Binding, string])[] = [
  ['redirect', REDIRECT],
  ['post', POST],
]

/** The first service of the kinds given, and how to reach it. */
function serviceOf(
  idp: XmlNode,
  name: string,
  kinds: readonly Binding[],
): { url: string; binding: Binding } | null {
  const services = Array.from(idp.getElementsByTagNameNS(MD, name))
  for (const [binding, uri] of BINDINGS) {
    if (!kinds.includes(binding)) continue
    const service = services.find((item) => item.getAttribute('Binding') === uri)
    const url = service?.getAttribute('Location')?.trim()
    if (url) return { url, binding }
  }
  return null
}

const isHttps = (url: string): boolean => /^https:\/\/[^\s]{1,2040}$/i.test(url)

/**
 * Reads an identity provider's SAML metadata: its entity id, its sign-in URL, its
 * signing certificates, whether it wants signed requests and its logout URL. The URL must be https and each certificate must parse.
 * @throws AuthwardError SAML_INVALID_METADATA, SAML_INVALID_CERTIFICATE
 */
export function parseIdpMetadata(xml: string): ParsedMetadata {
  const entity = entityOf(parseXml(xml, 'SAML_INVALID_METADATA'))
  const idpEntityId = entity.getAttribute('entityID')?.trim() ?? ''
  const [idp] = Array.from(entity.getElementsByTagNameNS(MD, 'IDPSSODescriptor'))
  if (!idp || !idpEntityId || idpEntityId.length > 1024) throw samlError('SAML_INVALID_METADATA')
  const signIn = serviceOf(idp, 'SingleSignOnService', ['redirect', 'post'])
  if (!signIn || !isHttps(signIn.url)) throw samlError('SAML_INVALID_METADATA')
  const logout = serviceOf(idp, 'SingleLogoutService', ['redirect'])
  const certificates = signingCertificates(idp)
  if (certificates.length === 0) throw samlError('SAML_INVALID_METADATA')
  return {
    idpEntityId,
    idpSsoUrl: signIn.url,
    idpSsoBinding: signIn.binding,
    signRequests: /^(true|1)$/.test(idp.getAttribute('WantAuthnRequestsSigned')?.trim() ?? ''),
    idpSloUrl: logout && isHttps(logout.url) ? logout.url : null,
    idpCertificates: normalizeCertificates(certificates),
  }
}
