import { describe, expect, it } from 'vitest'
import { emailOtp } from '../src/email-otp/plugin'
import { genericOAuth } from '../src/generic-oauth/plugin'
import { magicLink } from '../src/magic-link/plugin'
import { phoneNumber } from '../src/phone-number/plugin'

const noop = () => undefined

describe('plugin option bounds & HTTPS enforcement', () => {
  it('rejects invalid emailOtp bounds', () => {
    expect(() => emailOtp({ sendVerificationOTP: noop, expiresIn: 0 })).toThrow(/expiresIn/)
    expect(() => emailOtp({ sendVerificationOTP: noop, expiresIn: Number.NaN })).toThrow(
      /expiresIn/,
    )
    expect(() =>
      emailOtp({ sendVerificationOTP: noop, expiresIn: Number.POSITIVE_INFINITY }),
    ).toThrow(/expiresIn/)
    expect(() => emailOtp({ sendVerificationOTP: noop, allowedAttempts: 0 })).toThrow(
      /allowedAttempts/,
    )
    expect(() => emailOtp({ sendVerificationOTP: noop, allowedAttempts: 1.5 })).toThrow(
      /allowedAttempts/,
    )
  })

  it('rejects invalid phoneNumber bounds', () => {
    expect(() => phoneNumber({ sendOTP: noop, expiresIn: 0 })).toThrow(/expiresIn/)
    expect(() => phoneNumber({ sendOTP: noop, expiresIn: Number.POSITIVE_INFINITY })).toThrow(
      /expiresIn/,
    )
    expect(() => phoneNumber({ sendOTP: noop, allowedAttempts: 0 })).toThrow(/allowedAttempts/)
    expect(() => phoneNumber({ sendOTP: noop, maxCodesPerHour: 0 })).toThrow(/maxCodesPerHour/)
    expect(() => phoneNumber({ sendOTP: noop, maxCodesPerUserPerHour: 0 })).toThrow(
      /maxCodesPerUserPerHour/,
    )
    expect(() => phoneNumber({ sendOTP: noop, maxCodesPerHourOverall: -1 })).toThrow(
      /maxCodesPerHourOverall/,
    )
  })

  it('rejects invalid magicLink bounds', () => {
    expect(() => magicLink({ sendMagicLink: noop, expiresIn: 0 })).toThrow(/expiresIn/)
    expect(() => magicLink({ sendMagicLink: noop, expiresIn: Number.NaN })).toThrow(/expiresIn/)
    expect(() => magicLink({ sendMagicLink: noop, expiresIn: Number.POSITIVE_INFINITY })).toThrow(
      /expiresIn/,
    )
  })

  it('enforces HTTPS (with localhost exception) on genericOAuth manual and override URLs', () => {
    const base = {
      providerId: 'corp',
      clientId: 'id',
      authorizationUrl: 'https://id.example.com/auth',
      tokenUrl: 'https://id.example.com/token',
    }
    expect(() =>
      genericOAuth({ config: [{ ...base, authorizationUrl: 'http://id.example.com/auth' }] }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({ config: [{ ...base, tokenUrl: 'http://169.254.169.254/token' }] }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({ config: [{ ...base, userInfoUrl: 'http://id.example.com/userinfo' }] }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({ config: [{ ...base, revocationUrl: 'http://id.example.com/revoke' }] }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({
        config: [
          { ...base, jwksUrl: 'http://id.example.com/jwks', issuer: 'https://id.example.com' },
        ],
      }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({
        config: [
          {
            providerId: 'disc',
            clientId: 'id',
            discoveryUrl: 'https://id.example.com',
            userInfoUrl: 'http://evil.example.com/userinfo',
          },
        ],
      }),
    ).toThrow(/https/i)
    expect(() =>
      genericOAuth({
        config: [
          {
            ...base,
            authorizationUrl: 'http://localhost:8080/auth',
            tokenUrl: 'http://127.0.0.1:8080/token',
          },
        ],
      }),
    ).not.toThrow()
  })
})
