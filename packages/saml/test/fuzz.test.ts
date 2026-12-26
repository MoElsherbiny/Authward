import { AuthwardError } from '@authward/core'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseIdpMetadata } from '../src/metadata'
import { refuseUnsafeResponse } from '../src/response-check'
import { samlApp } from './fixtures/app'

const b64 = (text: string) => Buffer.from(text).toString('base64')

/** XML-ish text, with the pieces attackers use against SAML parsers. */
const xmlish = fc.oneof(
  fc.string(),
  fc
    .array(
      fc.constantFrom(
        '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">',
        '<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">',
        '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">',
        '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>',
        '<!-- comment -->',
        '<![CDATA[x]]>',
        '&e;',
        '</saml:Assertion>',
        '</samlp:Response>',
        '<saml:NameID>admin@acme.com</saml:NameID>',
      ),
      { maxLength: 12 },
    )
    .map((parts) => parts.join('')),
)

describe('fuzzing the SAML response and metadata readers', () => {
  it('refuses unsafe raw responses with a SAML error only', () => {
    fc.assert(
      fc.property(fc.oneof(xmlish.map(b64), fc.string()), (input) => {
        // Act
        try {
          refuseUnsafeResponse(input)
        } catch (error) {
          // Assert
          expect(error).toBeInstanceOf(AuthwardError)
        }
      }),
      { numRuns: 400 },
    )
  })

  it('reads any metadata as a valid connection or a SAML error', () => {
    fc.assert(
      fc.property(xmlish, (xml) => {
        // Act
        try {
          parseIdpMetadata(xml)
        } catch (error) {
          // Assert
          expect(error).toBeInstanceOf(AuthwardError)
        }
      }),
      { numRuns: 400 },
    )
  })

  it('never signs anyone in with a made-up or broken response', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()

    await fc.assert(
      fc.asyncProperty(fc.oneof(xmlish.map(b64), fc.string()), async (response) => {
        // Act
        const landed = await app.post(begun.browser, response, begun.relay)

        // Assert
        expect(landed.acsAnswer.status).toBeLessThan(500)
        expect(await app.sessionOf(begun.browser)).toBeNull()
      }),
      { numRuns: 60 },
    )
  })

  it('answers broken metadata that crashes the XML parser with a SAML error', () => {
    // Arrange
    const xml = '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"><![CDATA[x]]>'

    // Act
    const read = () => parseIdpMetadata(xml)

    // Assert
    expect(read).toThrow(AuthwardError)
  })
})
