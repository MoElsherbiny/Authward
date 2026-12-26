import { parseCookies, serializeCookie } from '../../cookies/cookie-header'
import { signValue, verifySignedValue } from '../../cookies/signing'
import { normalizeEmail } from '../../credentials/accounts'
import { keyedHash, keyedHashes } from '../../crypto/sealed'
import { AuthwardError } from '../../domain/errors'
import type { User } from '../../domain/models'
import { authUrl, checkCallbackURL, withQuery } from '../../http/callback-url'
import type { EndpointContext, Redirect } from '../../http/endpoint'
import { getCurrentSession } from '../../session/current-session'
import { flowCookie } from '../../session/session-cookies'
import { confirmPage } from './confirm-page'
import { done, type StatusResult } from './guards'
import type { TokenQuery } from './schemas'

const PURPOSE = 'email-link'
const DAY = 24 * 60 * 60

/** What an emailed link does when it is confirmed. */
export type EmailLinkAction =
  'verify-email' | 'change-email' | 'confirm-email-change' | 'delete-user'

/** What an email link endpoint answers. */
export type EmailLinkResult = StatusResult | Redirect | Response

/** Who a link is for, read without using it up. */
export interface EmailLinkTarget {
  readonly action: EmailLinkAction
  readonly user: Pick<User, 'id' | 'email'>
}

/**
 * Marks this browser as the one that asked for a link to this address, so opening the link
 * here needs no second press. Set it whether or not the address has an account.
 */
export async function rememberLinkRequest(ctx: EndpointContext, email: string): Promise<void> {
  const { name, attributes } = flowCookie(ctx, 'email_link')
  const hash = await keyedHash(ctx.context, PURPOSE, normalizeEmail(email))
  const value = await signValue(hash, await ctx.context.keyring.hmacKey(PURPOSE))
  ctx.setHeader('set-cookie', serializeCookie(name, value, { ...attributes, maxAge: DAY }))
}

async function askedHere(ctx: EndpointContext, email: string): Promise<boolean> {
  const signed = parseCookies(ctx.headers.get('cookie')).get(flowCookie(ctx, 'email_link').name)
  if (!signed) return false
  const hash = await verifySignedValue(signed, await ctx.context.keyring.hmacKeys(PURPOSE))
  if (!hash) return false
  return (await keyedHashes(ctx.context, PURPOSE, normalizeEmail(email))).includes(hash)
}

/**
 * Whether opening the link is enough. Mail scanners open every link, with no cookies, so by
 * default only the browser that asked for the link, or one signed in as the same user, may act
 * on a plain `GET`. Your own server calling `auth.api` with no request always may.
 */
async function mayActOnOpen(ctx: EndpointContext, target: EmailLinkTarget): Promise<boolean> {
  const { confirm } = ctx.context.resolved.emailLinks
  if (confirm === 'never' || ctx.request === undefined) return true
  if (confirm === 'always') return false
  if (await askedHere(ctx, target.user.email)) return true
  const current = await getCurrentSession(ctx, { disableCookieCache: true, disableRefresh: true })
  return current?.user.id === target.user.id
}

/** How one kind of link is read and carried out. */
export interface EmailLinkSteps {
  /** The route both the link and the confirm button use. */
  readonly path: string
  /** Finds who the link is for without using it. `null` for a bad or used link. */
  readonly peek: (token: string) => Promise<EmailLinkTarget | null>
  /** Uses the link and does what it says. Returns false for a bad or used link. */
  readonly act: (token: string, callbackURL: string | undefined) => Promise<boolean>
}

function refused(ctx: EndpointContext, callbackURL: string | undefined): Redirect {
  if (callbackURL) return ctx.redirect(withQuery(callbackURL, { error: 'INVALID_TOKEN' }))
  throw new AuthwardError('INVALID_TOKEN')
}

/** Answers a link that was opened: does it, or asks the person to confirm first. */
export async function openEmailLink(
  ctx: EndpointContext,
  steps: EmailLinkSteps,
  { token }: TokenQuery,
  callbackURL: string | undefined,
): Promise<EmailLinkResult> {
  const target = await steps.peek(token)
  if (!target) return refused(ctx, callbackURL)
  if (await mayActOnOpen(ctx, target)) return confirmEmailLink(ctx, steps, { token }, callbackURL)
  const fields = { token, ...(callbackURL ? { callbackURL } : {}) }
  const { confirmURL } = ctx.context.resolved.emailLinks
  const page = checkCallbackURL(ctx, confirmURL)
  if (page) return ctx.redirect(withQuery(page, { ...fields, action: target.action }))
  return confirmPage(target.action, authUrl(ctx, steps.path), fields)
}

/** Carries out a link after the confirm button, or a call from the app's own confirm page. */
export async function confirmEmailLink(
  ctx: EndpointContext,
  steps: EmailLinkSteps,
  { token }: TokenQuery,
  callbackURL: string | undefined,
): Promise<StatusResult | Redirect> {
  if (!(await steps.act(token, callbackURL))) return refused(ctx, callbackURL)
  return callbackURL ? ctx.redirect(callbackURL) : done
}
