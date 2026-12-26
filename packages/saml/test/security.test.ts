import { describe, expect, it } from 'vitest'
import { isDeliveredTo, readLogoutMessage } from '../src/message'
import { refuseUnsafeResponse } from '../src/response-check'
import { Browser, samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'
import { logoutRequestXml } from './fixtures/slo'

const b64 = (xml: string) => Buffer.from(xml).toString('base64')
const ASSERTION = 'urn:oasis:names:tc:SAML:2.0:assertion'
const PROTOCOL = 'urn:oasis:names:tc:SAML:2.0:protocol'
const DSIG = 'http://www.w3.org/2000/09/xmldsig#'
const IDP_SLO = 'https://idp.test/slo'

describe('POST Single Logout unsigned ds:Object SessionIndex injection (High #11)', () => {
  it('ignores SessionIndex injected inside ds:Signature/ds:Object and revokes all user sessions', async () => {
    const { privateKey, cert } = await keyPair('sp.test')
    const app = await samlApp({ signingKeys: [{ privateKey, certificate: cert }] })
    await app.setUp({ idpSloUrl: IDP_SLO })
    const slo = app.acs.replace('/acs/', '/slo/')
    const { browser } = await app.signIn({ sessionIndex: '_real_session' })

    const raw = logoutRequestXml(app.idp, { destination: slo })
    const signed = app.idp.sign(raw, 'LogoutRequest', {})
    // Enveloped-signature transform strips <Signature> during digest calculation, so adding
    // <Object><samlp:SessionIndex>bogus</samlp:SessionIndex></Object> keeps the signature valid.
    const poisoned = signed.replace(
      '</Signature>',
      `<Object xmlns="${DSIG}"><samlp:SessionIndex xmlns:samlp="${PROTOCOL}">bogus</samlp:SessionIndex></Object></Signature>`,
    )

    const answer = await new Browser(app.auth).call('/saml/slo/acme', {
      form: { SAMLRequest: b64(poisoned) },
    })

    expect(answer.headers.get('location')?.startsWith(IDP_SLO)).toBe(true)
    expect(await app.sessionOf(browser)).toBeNull()
  })

  it('readLogoutMessage returns only direct child SessionIndex elements of LogoutRequest', () => {
    const xml = `<samlp:LogoutRequest xmlns:samlp="${PROTOCOL}" xmlns:ds="${DSIG}" ID="_1" IssueInstant="2026-01-01T00:00:00Z"><ds:Signature><ds:Object><samlp:SessionIndex>injected</samlp:SessionIndex></ds:Object></ds:Signature><samlp:Extensions><samlp:SessionIndex>nested</samlp:SessionIndex></samlp:Extensions><samlp:SessionIndex>direct</samlp:SessionIndex></samlp:LogoutRequest>`
    expect(readLogoutMessage(xml).sessionIndexes).toEqual(['direct'])
  })
})

describe('DOM-based algorithm allowlist and encrypted element rejection (High #12)', () => {
  it('rejects XML-entity-encoded SHA-1 algorithms in end-to-end ACS sign-in', async () => {
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()
    const sha1Xml = app.idp.responseXml({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: begun.requestId,
      algorithm: 'sha1',
    })
    const obfuscated = sha1Xml
      .replace(/#rsa-sha1/g, '#rsa-&#x73;ha1')
      .replace(/#sha1/g, '#&#x73;ha1')

    const landed = await app.post(begun.browser, b64(obfuscated), begun.relay)

    expect(landed.location).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(begun.browser)).toBeNull()
  })

  it('rejects entity-encoded SHA-1, MD5, HMAC, and EncryptedID across arbitrary prefixes', () => {
    const entitySig = b64(
      `<r xmlns:x="${DSIG}"><x:SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-&#x73;ha1"/></r>`,
    )
    const entityDigest = b64(
      `<r xmlns:x="${DSIG}"><x:DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#&#x73;ha1"/></r>`,
    )
    const hmacSig = b64(
      `<r xmlns:x="${DSIG}"><x:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#hmac-sha256"/></r>`,
    )
    const encryptedId = b64(`<r xmlns:z="${ASSERTION}"><z:EncryptedID/></r>`)
    const encryptedAssertion = b64(`<r xmlns:z="${ASSERTION}"><z:EncryptedAssertion/></r>`)

    for (const bad of [entitySig, entityDigest, hmacSig, encryptedId, encryptedAssertion])
      expect(() => refuseUnsafeResponse(bad)).toThrow()

    expect(() => refuseUnsafeResponse('not!valid!base64')).toThrow()
    expect(() =>
      refuseUnsafeResponse(b64(`<r xmlns:x="${DSIG}"><x:SignatureMethod/></r>`)),
    ).toThrow()
    expect(() => refuseUnsafeResponse(b64(`<r xmlns:x="${DSIG}"><x:DigestMethod/></r>`))).toThrow()
  })
})

describe('SubjectConfirmation hardening in isDeliveredTo (Low #7)', () => {
  const acs = 'http://app.test/api/auth/saml/acs/acme'
  const now = Date.parse('2026-06-01T12:00:00Z')
  const past = '2026-06-01T11:50:00Z'
  const future = '2026-06-01T12:10:00Z'
  const later = '2026-06-01T12:20:00Z'

  it('enforces NotBefore on SubjectConfirmationData and ignores nested SubjectConfirmation', () => {
    const validWithNotBefore = `<saml:Assertion xmlns:saml="${ASSERTION}"><saml:Subject><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="${acs}" InResponseTo="_req1" NotBefore="${past}" NotOnOrAfter="${later}"/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`
    const notYetValid = `<saml:Assertion xmlns:saml="${ASSERTION}"><saml:Subject><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="${acs}" NotBefore="${future}" NotOnOrAfter="${later}"/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`
    const badNotBefore = `<saml:Assertion xmlns:saml="${ASSERTION}"><saml:Subject><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="${acs}" NotBefore="not-a-date" NotOnOrAfter="${later}"/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`
    const nonBearer = `<saml:Assertion xmlns:saml="${ASSERTION}"><saml:Subject><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:holder-of-key"><saml:SubjectConfirmationData Recipient="${acs}" NotOnOrAfter="${later}"/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`
    const nestedInAdvice = `<saml:Assertion xmlns:saml="${ASSERTION}"><saml:Subject/><saml:Advice><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="${acs}" NotOnOrAfter="${later}"/></saml:SubjectConfirmation></saml:Advice></saml:Assertion>`
    const noSubject = `<saml:Assertion xmlns:saml="${ASSERTION}"/>`
    const wrongRoot = `<saml:Other xmlns:saml="${ASSERTION}"/>`

    expect(isDeliveredTo(validWithNotBefore, acs, now, 30_000, '_req1')).toBe(true)
    expect(isDeliveredTo(validWithNotBefore, acs, now, 30_000, '_other')).toBe(false)
    expect(isDeliveredTo(notYetValid, acs, now, 30_000)).toBe(false)
    expect(isDeliveredTo(badNotBefore, acs, now, 30_000)).toBe(false)
    expect(isDeliveredTo(nonBearer, acs, now, 30_000)).toBe(false)
    expect(isDeliveredTo(nestedInAdvice, acs, now, 30_000)).toBe(false)
    expect(isDeliveredTo(noSubject, acs, now, 30_000)).toBe(false)
    expect(isDeliveredTo(wrongRoot, acs, now, 30_000)).toBe(false)
  })

  it('binds Recipient validation to the SubjectConfirmation matching InResponseTo', async () => {
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()
    const input = { acs: app.acs, audience: app.audience, inResponseTo: begun.requestId }
    const until = new Date(Date.now() + 300_000).toISOString()
    // Confirmation 1 carries valid InResponseTo but wrong Recipient; Confirmation 2 carries our
    // Recipient but no InResponseTo. Together they must NOT satisfy both checks separately.
    const splitAssertion = app.idp
      .assertion({ ...input, recipient: 'https://other-app.test/acs' })
      .replace(
        '</saml:Subject>',
        `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData NotOnOrAfter="${until}" Recipient="${app.acs}"/></saml:SubjectConfirmation></saml:Subject>`,
      )
    const signed = app.idp.sign(splitAssertion, 'Assertion', {})
    const landed = await app.post(begun.browser, b64(app.idp.wrap(input, signed)), begun.relay)

    expect(landed.location).toContain('error=saml_invalid_response')
    expect(await app.sessionOf(begun.browser)).toBeNull()
  })
})
