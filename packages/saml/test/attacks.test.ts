import { describe, expect, it } from 'vitest'
import { samlApp } from './fixtures/app'
import { keyPair } from './fixtures/idp'

const b64 = (xml: string) => Buffer.from(xml).toString('base64')

/** Signs in with a forged or broken response and answers where the browser lands. */
async function attempt(
  build: (app: Awaited<ReturnType<typeof samlApp>>, requestId: string) => string,
) {
  const app = await samlApp()
  await app.setUp()
  const begun = await app.start()
  const landed = await app.post(begun.browser, build(app, begun.requestId), begun.relay)
  return { app, begun, landed, session: await app.sessionOf(begun.browser) }
}

describe('SAML response checks', () => {
  it('rejects an unsigned assertion', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, sign: 'none' }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects a response signed only at the top, without a signed assertion', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, sign: 'response' }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects a tampered assertion', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) => {
      const input = { acs: app.acs, audience: app.audience, inResponseTo }
      const signed = app.idp.signedAssertion(input).replace(/ada@acme\.com/g, 'owner@acme.com')
      return b64(app.idp.wrap(input, signed))
    })

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects signature wrapping: an unsigned assertion beside a signed one', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) => {
      const input = { acs: app.acs, audience: app.audience, inResponseTo }
      const signed = app.idp.signedAssertion(input)
      const evil = app.idp.assertion({ ...input, email: 'owner@acme.com' })
      return b64(app.idp.wrap(input, evil + signed))
    })

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects signature wrapping: the signed assertion hidden inside an evil one', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) => {
      const input = { acs: app.acs, audience: app.audience, inResponseTo }
      const signed = app.idp.signedAssertion(input)
      const evil = app.idp
        .assertion({ ...input, email: 'owner@acme.com' })
        .replace('</saml:Subject>', `</saml:Subject><saml:Advice>${signed}</saml:Advice>`)
      return b64(app.idp.wrap(input, evil))
    })

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects an assertion signed by another key', async () => {
    // Arrange
    const stranger = await keyPair('evil.test')

    // Act
    const { landed, session } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, key: stranger }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects SHA-1 signatures', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, algorithm: 'sha1' }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects an expired assertion', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, lifetime: -300 }),
    )

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects an assertion for another audience or from another issuer', async () => {
    // Arrange, Act
    const audience = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: 'https://other.test/sp', inResponseTo }),
    )
    const issuer = await attempt((app, inResponseTo) =>
      app.idp.response({
        acs: app.acs,
        audience: app.audience,
        inResponseTo,
        issuer: 'https://evil.test',
      }),
    )

    // Assert
    expect(audience.landed.location).toContain('error=saml_invalid_response')
    expect(issuer.landed.location).toContain('error=saml_invalid_response')
  })

  it('rejects a DOCTYPE before parsing it', async () => {
    // Arrange, Act
    const { landed, session } = await attempt((app, inResponseTo) => {
      const xml = app.idp.responseXml({ acs: app.acs, audience: app.audience, inResponseTo })
      return b64(`<!DOCTYPE r [<!ENTITY x "y">]>${xml}`)
    })

    // Assert
    expect(landed.location).toContain('error=saml_invalid_response')
    expect(session).toBeNull()
  })

  it('rejects a replayed response, even in the browser that started the sign-in', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: begun.requestId,
    })
    await app.post(begun.browser, response, begun.relay)

    // Act
    const again = await app.start(begun.browser)
    const replay = await app.post(again.browser, response, again.relay)

    // Assert
    expect(replay.location).toContain('error=saml_invalid_response')
  })

  it('rejects an answer to a request made in another browser', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const attacker = await app.start()
    const victim = await app.start()
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: attacker.requestId,
    })

    // Act
    const landed = await app.post(victim.browser, response, attacker.relay)

    // Assert
    expect(landed.location).toContain('error=saml_request_mismatch')
    expect(await app.sessionOf(victim.browser)).toBeNull()
  })

  it('rejects a response whose relay value does not match the browser', async () => {
    // Arrange
    const app = await samlApp()
    await app.setUp()
    const begun = await app.start()
    const response = app.idp.response({
      acs: app.acs,
      audience: app.audience,
      inResponseTo: begun.requestId,
    })

    // Act
    const landed = await app.post(begun.browser, response, 'f'.repeat(64))

    // Assert
    expect(landed.location).toContain('error=saml_request_mismatch')
  })

  it('does not leak which check failed', async () => {
    // Arrange, Act
    const { landed } = await attempt((app, inResponseTo) =>
      app.idp.response({ acs: app.acs, audience: app.audience, inResponseTo, lifetime: -300 }),
    )

    // Assert
    expect(landed.next).toMatch(/\?error=saml_invalid_response$/)
    expect(landed.acsAnswer.headers.get('referrer-policy')).toBe('no-referrer')
  })
})
