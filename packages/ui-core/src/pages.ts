import { challengeFrom, type TwoFactorData } from './after-sign-in'
import { errorFromQuery } from './errors'
import {
  type AuthPageSearch,
  checkBasePath,
  emailParam,
  firstParam,
  limited,
  loops,
  onlySegment,
  pathWithin,
} from './pages-address'
import type { FlowError } from './types'
import { safeRedirect } from './validate'

/** Every page the hosted `/auth` routes can show. */
export const authPageNames = [
  'sign-in',
  'sign-up',
  'forgot-password',
  'reset-password',
  'magic-link',
  'email-code',
  'phone-code',
  'sso',
  'two-factor',
  'verify-email',
  'accept-invitation',
  'consent',
  'logout',
  'device',
  'account',
  'organization',
] as const

/** One hosted page, such as `sign-in` or `account`. */
export type AuthPageName = (typeof authPageNames)[number]

/**
 * The pages that need nothing beyond the core server, and `two-factor`, where every sign-in
 * that left the page comes back.
 */
export const defaultAuthPages: readonly AuthPageName[] = [
  'sign-in',
  'sign-up',
  'forgot-password',
  'reset-password',
  'verify-email',
  'two-factor',
  'account',
]

/** Settings for the hosted pages. */
export interface AuthPagesOptions {
  /** Where the pages live, such as `/auth`. Letters, digits, `-`, `_` and `/` only. */
  readonly basePath?: string | undefined
  /** The pages to serve. Any other address under `basePath` is "not found". */
  readonly pages?: readonly AuthPageName[] | undefined
  /** Where people go after signing in when no safe `?next=` was given. Default `/`. */
  readonly home?: string | undefined
  /** Other origins a `?next=` may point to, such as `https://app.example.com`. */
  readonly allowedOrigins?: readonly string[] | undefined
}

/** The links between the hosted pages. Pages you turned off are left out. */
export interface AuthPageLinks {
  readonly signIn?: string
  readonly signUp?: string
  readonly forgotPassword?: string
  readonly resetPassword?: string
  readonly verifyEmail?: string
  /** Sign in again, although someone is signed in, then come back to this page. */
  readonly reauthenticate?: string
}

/**
 * A resolved hosted page. It is plain data, so a server can resolve it and pass it to a
 * client component.
 */
export interface AuthPageRoute {
  readonly page: AuthPageName
  readonly basePath: string
  /** Where to go after signing in, already checked with `safeRedirect`. */
  readonly next: string
  /**
   * Where a sign-in that leaves the page comes back: the two-factor page, which asks for the
   * second step, shows an error or goes on to `next`. Just `next` when that page is off.
   */
  readonly returnURL: string
  /** The reset token from `?token=`, or `null`. The reset screen checks its shape. */
  readonly token: string | null
  /** The invitation from `?invitationId=`, or `null`. The invitation screen checks its shape. */
  readonly invitationId: string | null
  /** The request a consent or sign-out page answers, or `null`. The screen checks its shape. */
  readonly request: string | null
  /** The code from a device's link, from `?user_code=`, or `null`. */
  readonly userCode: string | null
  /** A prefilled address from `?email=` or `?login_hint=`, or `null` when it isn't one. */
  readonly email: string | null
  /** The second step a redirect left open, from `?challenge=`, or `null`. */
  readonly challenge: TwoFactorData | null
  /** What went wrong before a redirect, from `?error=`, or `null`. */
  readonly error: FlowError | null
  /** `true` with `?prompt=login`: show the form even to someone who is signed in. */
  readonly signInAgain: boolean
  /** Links between the pages, each keeping `?next=`. */
  readonly links: AuthPageLinks
  /** The sign-in page with `?next=` set to this page, for pages that need a session. */
  readonly signInHref: string
}

const LIMITS = { token: 512, id: 128, code: 32 } as const
/** Pages people come back to after signing in, with the parameter that must survive. */
const KEPT: Partial<Record<AuthPageName, string>> = {
  'accept-invitation': 'invitationId',
  consent: 'consent_request',
  logout: 'logout_request',
  device: 'user_code',
}
const SESSION_PAGES: readonly AuthPageName[] = ['account', 'organization', 'consent', 'device']

function isPage(name: string, pages: readonly AuthPageName[]): name is AuthPageName {
  return (pages as readonly string[]).includes(name)
}

/** This page's own address, with only the parameter it needs. */
function selfHref(page: AuthPageName, basePath: string, search: AuthPageSearch): string {
  const name = KEPT[page]
  const value = name ? (firstParam(search, name) ?? null) : null
  const own = page === 'accept-invitation' ? (value ?? firstParam(search, 'id')) : value
  const kept = name ? limited(own, LIMITS.id) : null
  const path = `${basePath}/${page}`
  return kept ? `${path}?${name}=${encodeURIComponent(kept)}` : path
}

/** An open second step or an error decides what a sign-in address shows. */
function shownPage(
  asked: AuthPageName,
  challenge: TwoFactorData | null,
  error: FlowError | null,
): AuthPageName {
  if (asked === 'sign-in' && challenge) return 'two-factor'
  return asked === 'two-factor' && error && !challenge ? 'sign-in' : asked
}

/**
 * Works out which hosted page an address shows. `path` is the address (`/auth/sign-up`)
 * or the segments after the base path (`['sign-up']`). Returns `null` for anything that
 * isn't one of your pages, so you can answer "not found".
 */
export function resolveAuthPage(
  path: string | readonly string[] | null | undefined,
  search: AuthPageSearch,
  options: AuthPagesOptions = {},
): AuthPageRoute | null {
  const basePath = checkBasePath(options.basePath ?? '/auth')
  const pages = options.pages ?? defaultAuthPages
  const asked = Array.isArray(path) ? onlySegment(path) : pathWithin(path as string, basePath)
  if (!isPage(asked, pages)) return null
  const read = (name: string, max: number): string | null => limited(firstParam(search, name), max)
  const error = errorFromQuery(read('error', 128))
  const challenge = challengeFrom(
    read('challenge', 64),
    read('methods', 256)?.split(',') ?? undefined,
  )
  const page = shownPage(asked, challenge, error)
  const allowed = [...(options.allowedOrigins ?? [])]
  const home = safeRedirect(options.home, '/', allowed)
  // The OpenID provider sends people here with `callbackURL`.
  const wanted = firstParam(search, 'next') ?? firstParam(search, 'callbackURL')
  const target = safeRedirect(wanted, home, allowed)
  const self = selfHref(page, basePath, search)
  // Links on a page people come back to lead back to it, not to where it would go next.
  const next = loops(target, basePath) ? home : target
  const back = page in KEPT ? self : next
  const query = (to: string, extra = ''): string => {
    const parts = [extra, to === home ? '' : `next=${encodeURIComponent(to)}`].filter(Boolean)
    return parts.length > 0 ? `?${parts.join('&')}` : ''
  }
  const href = (name: AuthPageName, to = back, extra = ''): string | undefined =>
    isPage(name, pages) ? `${basePath}/${name}${query(to, extra)}` : undefined
  const links = Object.fromEntries(
    Object.entries({
      signIn: href('sign-in'),
      signUp: href('sign-up'),
      forgotPassword: href('forgot-password'),
      resetPassword: href('reset-password'),
      verifyEmail: href('verify-email'),
      reauthenticate: loops(self, basePath) ? undefined : href('sign-in', self, 'prompt=login'),
    }).filter(([, value]) => value !== undefined),
  )
  return {
    page,
    basePath,
    next,
    returnURL: href('two-factor', next) ?? next,
    token: read('token', LIMITS.token),
    invitationId: read('invitationId', LIMITS.id) ?? read('id', LIMITS.id),
    request: read('consent_request', LIMITS.id) ?? read('logout_request', LIMITS.id),
    userCode: read('user_code', LIMITS.code),
    email: emailParam(firstParam(search, 'email')) ?? emailParam(firstParam(search, 'login_hint')),
    challenge,
    error,
    signInAgain: read('prompt', 64)?.split(' ').includes('login') ?? false,
    links,
    signInHref: `${basePath}/sign-in?next=${encodeURIComponent(self)}`,
  }
}

/** The pages that need a signed-in user. */
export function authPageNeedsSession(page: AuthPageName): boolean {
  return SESSION_PAGES.includes(page)
}

/**
 * Where to send the browser instead of showing the page, or `null` to show it: signed-out
 * people on a settings page go to sign in, and people with nothing left to do go to `next`.
 * With `?prompt=login` the sign-in form shows even to someone who is signed in.
 */
export function authPageRedirect(route: AuthPageRoute, signedIn: boolean): string | null {
  const { page, next, challenge, error } = route
  if (authPageNeedsSession(page)) return signedIn ? null : route.signInHref
  if (page === 'two-factor') return challenge ? null : next
  const entry = page === 'sign-in' || page === 'sign-up'
  return entry && signedIn && !route.signInAgain && !error ? next : null
}
