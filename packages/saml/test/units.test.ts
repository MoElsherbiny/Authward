import type { Profile } from '@node-saml/node-saml'
import { describe, expect, it } from 'vitest'
import { certificateExpiry, normalizeCertificate } from '../src/certificates'
import { saml } from '../src/plugin'
import { resultFrom } from '../src/profile'
import { refuseUnsafeResponse } from '../src/response-check'
import type { SamlConnection } from '../src/types'
import { keyPair } from './fixtures/idp'

const row = {
  id: 'c1',
  attributeMapping: { groups: 'groups' },
  roleMapping: [{ group: 'admins', role: 'admin' }],
} as unknown as SamlConnection

const profile = (extra: Partial<Profile>): Profile =>
  ({ issuer: 'https://idp.test', nameID: 'ada@acme.com', nameIDFormat: 'x', ...extra }) as Profile

describe('SAML profile mapping', () => {
  it('keeps only groups the connection maps, lowercases the email and copies the request id', () => {
    // Arrange
    const input = profile({
      nameID: 'Ada@Acme.com',
      inResponseTo: '_abc',
      attributes: { groups: ['admins', 'everyone', 'staff'] },
    } as Partial<Profile>)

    // Act
    const result = resultFrom(input, row, 'relay')

    // Assert
    expect(result.email).toBe('ada@acme.com')
    expect(result.groups).toEqual(['admins'])
    expect(result.inResponseTo).toBe('_abc')
    expect(result.relay).toBe('relay')
  })

  it('falls back to the common email attributes when the NameID is not an email', () => {
    // Arrange
    const input = profile({
      nameID: '00u1abcd',
      attributes: {
        'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': 'grace@acme.com',
      },
    } as Partial<Profile>)

    // Act
    const result = resultFrom(input, row, undefined)

    // Assert
    expect(result.subject).toBe('00u1abcd')
    expect(result.email).toBe('grace@acme.com')
  })
})

describe('explicit mappings', () => {
  const mapping = { ...row, attributeMapping: { subject: 'uid', email: 'address', name: 'label' } }
  it('uses the configured subject, primary email and display name', () => {
    const input = profile({
      attributes: { uid: ['  user-42  '], address: ['Person@example.test'], label: '  Person ' },
    } as Partial<Profile>)
    expect(resultFrom(input, mapping, undefined)).toMatchObject({
      subject: 'user-42',
      email: 'person@example.test',
      name: 'Person',
      groups: null,
    })
  })
  it('requires the mapped identifier and omits invalid optional attributes', () => {
    expect(() => resultFrom(profile({}), mapping, undefined)).toThrow()
    const input = profile({
      attributes: { uid: 'subject', label: '  ', address: 'invalid' },
    } as Partial<Profile>)
    const result = resultFrom(input, mapping, undefined)
    expect(result.email).toBeUndefined()
    expect(result.name).toBeUndefined()
  })
})

describe('SAML certificates', () => {
  it('accepts a bare base64 body and gives back a PEM with its expiry', async () => {
    // Arrange
    const { cert } = await keyPair()
    const body = cert.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')

    // Act
    const pem = normalizeCertificate(body)

    // Assert
    expect(pem.startsWith('-----BEGIN CERTIFICATE-----')).toBe(true)
    expect(certificateExpiry(pem)?.getTime()).toBeGreaterThan(Date.now())
  })
})

describe('SAML response pre-check', () => {
  const b64 = (xml: string) => Buffer.from(xml).toString('base64')

  it('refuses SHA-1, encrypted assertions, DOCTYPEs and text that is not base64', () => {
    // Arrange
    const sha1 = b64(
      '<ds:SignatureMethod xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>',
    )
    const encrypted = b64(
      '<saml:EncryptedAssertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"/>',
    )
    const doctype = b64('<!DOCTYPE x><Response/>')

    // Act, Assert
    for (const bad of [sha1, encrypted, doctype, '<Response/>'])
      expect(() => refuseUnsafeResponse(bad)).toThrow()
    expect(() => refuseUnsafeResponse(b64('<Response/>'))).not.toThrow()
  })

  it('declares SAML_ERROR_CODES on the saml plugin', () => {
    expect(saml().$ERROR_CODES).toHaveProperty('SAML_NOT_FOUND')
    expect(saml().$ERROR_CODES).toHaveProperty('SAML_INVALID_RESPONSE')
  })
})
