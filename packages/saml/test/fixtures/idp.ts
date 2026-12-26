import { randomBytes } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { generate } from 'selfsigned'
import { SignedXml } from 'xml-crypto'

const PROTOCOL = 'urn:oasis:names:tc:SAML:2.0:protocol'
const ASSERTION = 'urn:oasis:names:tc:SAML:2.0:assertion'
const SHA = {
  sha256: {
    signature: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    digest: 'http://www.w3.org/2001/04/xmlenc#sha256',
  },
  sha1: {
    signature: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  },
}

/** A signing key and its certificate. */
export interface KeyPair {
  readonly privateKey: string
  readonly cert: string
}

/** A new RSA key and self-signed SHA-256 certificate. */
export async function keyPair(name = 'idp.test'): Promise<KeyPair> {
  const pems = await generate([{ name: 'commonName', value: name }], {
    keySize: 2048,
    algorithm: 'sha256',
  })
  return { privateKey: pems.private, cert: pems.cert }
}

/** What goes into one response. Leave out what should take the normal value. */
export interface ResponseInput {
  readonly acs: string
  readonly audience: string
  readonly email?: string
  readonly nameId?: string
  readonly nameIdFormat?: string
  readonly inResponseTo?: string | undefined
  readonly groups?: readonly string[]
  readonly issuer?: string
  /** Seconds from now until the assertion stops being valid. Negative makes it expired. */
  readonly lifetime?: number
  /** Seconds to shift the issue time by, for old assertions. */
  readonly age?: number
  readonly sign?: 'assertion' | 'response' | 'both' | 'none'
  readonly algorithm?: 'sha256' | 'sha1'
  readonly key?: KeyPair
  readonly assertionId?: string
  readonly sessionIndex?: string
  /** Where the assertion says it is delivered. `null` leaves it out. */
  readonly recipient?: string | null
  /** Where the response says it is sent. `null` leaves it out. */
  readonly destination?: string | null
  /** Leaves the groups attribute out altogether. */
  readonly withoutGroups?: boolean
}

const attribute = (name: string, value: string | null | undefined, fallback: string) =>
  value === null ? '' : ` ${name}="${value ?? fallback}"`

const id = () => `_${randomBytes(16).toString('hex')}`
const at = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()
const xmlText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/** The request id inside a redirect URL to the identity provider. */
export function requestIdOf(url: string): string {
  const encoded = new URL(url).searchParams.get('SAMLRequest') ?? ''
  const xml = inflateRawSync(Buffer.from(encoded, 'base64')).toString('utf8')
  return /\bID="([^"]+)"/.exec(xml)?.[1] ?? ''
}

/** A local SAML identity provider that signs what tests ask it to. */
export class FakeSamlIdp {
  readonly entityId: string = 'https://idp.test/acme'
  readonly ssoUrl: string = 'https://idp.test/sso'
  constructor(readonly key: KeyPair) {}

  static async create(): Promise<FakeSamlIdp> {
    return new FakeSamlIdp(await keyPair())
  }

  /** The assertion XML, unsigned. */
  assertion(input: ResponseInput): string {
    const email = input.email ?? 'ada@acme.com'
    const replyTo = input.inResponseTo ? ` InResponseTo="${input.inResponseTo}"` : ''
    const now = at(-(input.age ?? 0))
    const until = at((input.lifetime ?? 300) - (input.age ?? 0))
    const groups = (input.groups ?? [])
      .map((group) => `<saml:AttributeValue>${xmlText(group)}</saml:AttributeValue>`)
      .join('')
    return `<saml:Assertion xmlns:saml="${ASSERTION}" ID="${input.assertionId ?? id()}" Version="2.0" IssueInstant="${now}"><saml:Issuer>${input.issuer ?? this.entityId}</saml:Issuer><saml:Subject><saml:NameID Format="${input.nameIdFormat ?? 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress'}">${xmlText(input.nameId ?? email)}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData${replyTo} NotOnOrAfter="${until}"${attribute('Recipient', input.recipient, input.acs)}/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${now}" NotOnOrAfter="${until}"><saml:AudienceRestriction><saml:Audience>${input.audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${now}" SessionIndex="${input.sessionIndex ?? '_session1'}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>${xmlText(email)}</saml:AttributeValue></saml:Attribute><saml:Attribute Name="displayName"><saml:AttributeValue>Ada Lovelace</saml:AttributeValue></saml:Attribute>${input.withoutGroups ? '' : `<saml:Attribute Name="groups">${groups}</saml:Attribute>`}</saml:AttributeStatement></saml:Assertion>`
  }

  /** The whole response XML around an assertion, unsigned. */
  wrap(input: ResponseInput, assertion: string): string {
    const replyTo = input.inResponseTo ? ` InResponseTo="${input.inResponseTo}"` : ''
    return `<samlp:Response xmlns:samlp="${PROTOCOL}" xmlns:saml="${ASSERTION}" ID="${id()}" Version="2.0" IssueInstant="${at(0)}"${attribute('Destination', input.destination, input.acs)}${replyTo}><saml:Issuer>${input.issuer ?? this.entityId}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${assertion}</samlp:Response>`
  }

  /** Signs the element `local` (Assertion or Response) in `xml`. */
  sign(xml: string, local: string, input: Pick<ResponseInput, 'key' | 'algorithm'>): string {
    const key = input.key ?? this.key
    const algorithm = SHA[input.algorithm ?? 'sha256']
    const signer = new SignedXml({
      privateKey: key.privateKey,
      publicCert: key.cert,
      signatureAlgorithm: algorithm.signature,
      canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
    })
    const path = `//*[local-name(.)='${local}']`
    signer.addReference({
      xpath: path,
      digestAlgorithm: algorithm.digest,
      transforms: [
        'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
        'http://www.w3.org/2001/10/xml-exc-c14n#',
      ],
    })
    signer.computeSignature(xml, {
      location: { reference: `${path}/*[local-name(.)='Issuer']`, action: 'after' },
    })
    return signer.getSignedXml()
  }

  /** A signed assertion, as XML, for building tampered responses. */
  signedAssertion(input: ResponseInput): string {
    return this.sign(this.assertion(input), 'Assertion', input)
  }

  /** The response XML, signed as asked. */
  responseXml(input: ResponseInput): string {
    const sign = input.sign ?? 'assertion'
    const assertion =
      sign === 'assertion' || sign === 'both' ? this.signedAssertion(input) : this.assertion(input)
    const response = this.wrap(input, assertion)
    return sign === 'response' || sign === 'both'
      ? this.sign(response, 'Response', input)
      : response
  }

  /** The response as the base64 form field the browser posts. */
  response(input: ResponseInput): string {
    return Buffer.from(this.responseXml(input)).toString('base64')
  }
}
