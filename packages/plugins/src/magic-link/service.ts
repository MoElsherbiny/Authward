import {
  AuthwardError,
  bytesToBase64Url,
  type CookieContext,
  hashToken,
  normalizeEmail,
} from '@authward/core'
import { readSignedCookie, setSignedCookie } from '../shared/cookie'
import type { MagicLinkOptions, MagicLinkSubject, ResolvedMagicLink } from './types'

/** The token purpose for magic links. */
export const PURPOSE = 'magic-link'
const COOKIE = 'magic_link'

/** Fills in defaults and checks the options. */
export function resolveMagicLink(options: MagicLinkOptions): ResolvedMagicLink {
  const expiresIn = options.expiresIn ?? 300
  if (!Number.isInteger(expiresIn) || expiresIn < 30 || expiresIn > 86_400)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'magicLink: expiresIn must be a whole number of seconds from 30 to 86400.',
    })
  const maxLinksPerHour = options.maxLinksPerHour ?? 10
  if (!Number.isInteger(maxLinksPerHour) || maxLinksPerHour < 1 || maxLinksPerHour > 1000)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'magicLink: maxLinksPerHour must be a whole number from 1 to 1000.',
    })
  return {
    sendMagicLink: options.sendMagicLink,
    expiresIn,
    maxLinksPerHour,
    disableSignUp: options.disableSignUp ?? false,
  }
}

/**
 * The hashed id of this browser for magic links. A new id is set in a signed cookie when
 * there is none, so the link can tell whether it was opened where it was asked for.
 */
export async function browserHash(
  ctx: CookieContext,
  settings: ResolvedMagicLink,
): Promise<string> {
  let id = await readSignedCookie(ctx, COOKIE)
  if (!id) {
    id = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))
    await setSignedCookie(ctx, COOKIE, id, settings.expiresIn)
  }
  return hashToken(id)
}

/** The hashed browser id from the cookie, without setting one. */
export async function currentBrowserHash(ctx: CookieContext): Promise<string | null> {
  const id = await readSignedCookie(ctx, COOKIE)
  return id ? hashToken(id) : null
}

/** Encodes what a token stands for, so it can live in the verification row. */
export function encodeSubject(email: string, name: string | undefined, browser: string): string {
  const subject: MagicLinkSubject = {
    e: normalizeEmail(email),
    b: browser,
    ...(name ? { n: name } : {}),
  }
  return JSON.stringify(subject)
}

/** Decodes a subject. Returns null for anything that isn't one. */
export function decodeSubject(raw: string): MagicLinkSubject | null {
  try {
    const value = JSON.parse(raw) as Partial<MagicLinkSubject>
    if (typeof value.e !== 'string' || typeof value.b !== 'string') return null
    return { e: value.e, b: value.b, ...(typeof value.n === 'string' ? { n: value.n } : {}) }
  } catch {
    return null
  }
}
