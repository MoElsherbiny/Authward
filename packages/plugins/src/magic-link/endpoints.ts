import {
  AuthwardError,
  authUrl,
  challengeUrl,
  checkCallbackURL,
  completeSignIn,
  consumeToken,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  findUserByEmail,
  isAuthwardError,
  issueToken,
  normalizeEmail,
  passwordlessUser,
  peekToken,
  type Redirect,
  type StandardSchemaV1,
  withQuery,
} from '@authward/core'
import { z } from 'zod'
import { clearPluginCookie } from '../shared/cookie'
import { deliverPrivately } from '../shared/deliver'
import { takeEmailBudget } from '../shared/throttle'
import { approvalPage } from './page'
import { browserHash, currentBrowserHash, decodeSubject, encodeSubject, PURPOSE } from './service'
import type { ResolvedMagicLink } from './types'

const url = z.string().max(2048).optional()

/** Body for `POST /sign-in/magic-link`. */
export interface MagicLinkBody {
  readonly email: string
  readonly name?: string | undefined
  readonly callbackURL?: string | undefined
  readonly newUserCallbackURL?: string | undefined
  readonly errorCallbackURL?: string | undefined
}

/** Query or form body of the verify endpoints. */
export interface MagicLinkVerifyInput {
  readonly token: string
  readonly callbackURL?: string | undefined
  readonly newUserCallbackURL?: string | undefined
  readonly errorCallbackURL?: string | undefined
}

const sendBody: StandardSchemaV1<MagicLinkBody> = z.object({
  email: z.string().trim().email().max(255),
  name: z.string().trim().min(1).max(200).optional(),
  callbackURL: url,
  newUserCallbackURL: url,
  errorCallbackURL: url,
})

const verifyInput: StandardSchemaV1<MagicLinkVerifyInput> = z.object({
  token: z.string().max(256),
  callbackURL: url,
  newUserCallbackURL: url,
  errorCallbackURL: url,
})

type Status = { status: boolean }

/** The magic link endpoints. */
export type MagicLinkEndpoints = {
  readonly signInMagicLink: Endpoint<
    '/sign-in/magic-link',
    'POST',
    typeof sendBody,
    undefined,
    Status
  >
  readonly magicLinkVerify: Endpoint<
    '/magic-link/verify',
    'GET',
    undefined,
    typeof verifyInput,
    Redirect | Response
  >
  readonly magicLinkConfirm: Endpoint<
    '/magic-link/verify',
    'POST',
    typeof verifyInput,
    undefined,
    Redirect
  >
}

type Urls = { callbackURL?: string; newUserCallbackURL?: string; errorCallbackURL?: string }

function checkUrls(ctx: EndpointContext, input: Omit<MagicLinkVerifyInput, 'token'>): Urls {
  const out: Urls = {}
  for (const key of ['callbackURL', 'newUserCallbackURL', 'errorCallbackURL'] as const) {
    const checked = checkCallbackURL(ctx, input[key])
    if (checked) out[key] = checked
  }
  return out
}

function errorRedirect(ctx: EndpointContext, urls: Urls, error: unknown): Redirect {
  if (!isAuthwardError(error)) throw error
  const target = urls.errorCallbackURL ?? urls.callbackURL ?? authUrl(ctx, '/error')
  return ctx.redirect(withQuery(target, { error: error.code.toLowerCase() }))
}

async function signIn(
  ctx: EndpointContext,
  settings: ResolvedMagicLink,
  token: string,
  urls: Urls,
): Promise<Redirect> {
  const raw = await consumeToken(ctx.context, PURPOSE, token)
  const subject = raw === null ? null : decodeSubject(raw)
  if (!subject) throw new AuthwardError('INVALID_TOKEN')
  clearPluginCookie(ctx, 'magic_link')
  const { user, isNew } = await passwordlessUser(ctx, {
    email: subject.e,
    name: subject.n,
    method: PURPOSE,
    disableSignUp: settings.disableSignUp,
  })
  const done = urls.callbackURL ?? '/'
  const result = await completeSignIn(ctx, user, PURPOSE)
  if ('challenge' in result) return ctx.redirect(challengeUrl(done, result))
  return ctx.redirect(isNew ? (urls.newUserCallbackURL ?? done) : done)
}

/** Builds the magic link endpoints for these settings. */
export function magicLinkEndpoints(settings: ResolvedMagicLink): MagicLinkEndpoints {
  /** Sends a sign-in link by email. */
  const signInMagicLink = createEndpoint(
    '/sign-in/magic-link',
    { method: 'POST', body: sendBody },
    async (ctx): Promise<Status> => {
      const urls = checkUrls(ctx, ctx.body)
      const browser = await browserHash(ctx, settings)
      const email = normalizeEmail(ctx.body.email)
      if (!(await takeEmailBudget(ctx.context, PURPOSE, email, settings.maxLinksPerHour)))
        return { status: true }
      const exists = await findUserByEmail(ctx.context.store, email)
      const subject = encodeSubject(email, ctx.body.name, browser)
      const token = await issueToken(ctx.context, PURPOSE, subject, settings.expiresIn)
      const link = authUrl(ctx, '/magic-link/verify', { token, ...urls })
      const request = ctx.request ?? new Request(link)
      const send = () =>
        settings.sendMagicLink({ email: ctx.body.email, url: link, token }, request)
      await deliverPrivately(ctx, 'sendMagicLink', exists || !settings.disableSignUp ? send : null)
      return { status: true }
    },
  )

  /** Checks the link from the email, signs the user in and redirects. */
  const magicLinkVerify = createEndpoint(
    '/magic-link/verify',
    { method: 'GET', blockImpersonation: true, query: verifyInput },
    async (ctx): Promise<Redirect | Response> => {
      let urls: Urls = {}
      try {
        urls = checkUrls(ctx, ctx.query)
        const raw = await peekToken(ctx.context, PURPOSE, ctx.query.token)
        const subject = raw === null ? null : decodeSubject(raw)
        if (!subject) throw new AuthwardError('INVALID_TOKEN')
        if ((await currentBrowserHash(ctx)) !== subject.b)
          return approvalPage(authUrl(ctx, '/magic-link/verify'), {
            token: ctx.query.token,
            ...urls,
          })
        return await signIn(ctx, settings, ctx.query.token, urls)
      } catch (error) {
        return errorRedirect(ctx, urls, error)
      }
    },
  )

  /** Checks a magic link token sent in a form body, signs the user in and redirects. */
  const magicLinkConfirm = createEndpoint(
    '/magic-link/verify',
    { method: 'POST', body: verifyInput },
    async (ctx): Promise<Redirect> => {
      let urls: Urls = {}
      try {
        urls = checkUrls(ctx, ctx.body)
        return await signIn(ctx, settings, ctx.body.token, urls)
      } catch (error) {
        return errorRedirect(ctx, { ...urls }, error)
      }
    },
  )

  return { signInMagicLink, magicLinkVerify, magicLinkConfirm }
}
