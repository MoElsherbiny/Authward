import {
  AuthwardError,
  authUrl,
  bytesToBase64Url,
  claimOnce,
  completeSignIn,
  consumeToken,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  findUserByEmail,
  issueToken,
  normalizeEmail,
  passwordlessUser,
  peekToken,
  type SessionData,
  type SignInChallenge,
  type StandardSchemaV1,
  utf8ToBytes,
  withQuery,
} from '@authward/core'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { passkeyError } from './errors'
import {
  checkCreation,
  creationOptions,
  credentialJson,
  isStored,
  savePasskey,
} from './registration'
import type { ResolvedPasskey } from './types'

const PURPOSE = 'passkey-sign-up'
/** Links one address may get in an hour. */
const MAX_LINKS = 10
const HOUR = 3600

/** Body for `POST /passkey/request-sign-up`. */
export interface RequestSignUpBody {
  readonly email: string
  readonly name?: string | undefined
}
/** Body for `POST /passkey/sign-up-options`. */
export interface SignUpOptionsBody {
  /** The token from the emailed link. */
  readonly token: string
}
/** Body for `POST /sign-up/passkey`. */
export interface SignUpPasskeyBody extends SignUpOptionsBody {
  readonly response: RegistrationResponseJSON
  /** A name for the passkey, such as `MacBook`. */
  readonly name?: string | undefined
}

const token = z.string().min(1).max(256)
const requestBody: StandardSchemaV1<RequestSignUpBody> = z.object({
  email: z.string().trim().email().max(255),
  name: z.string().trim().min(1).max(200).optional(),
})
const optionsBody: StandardSchemaV1<SignUpOptionsBody> = z.object({ token })
const signUpBody: StandardSchemaV1<SignUpPasskeyBody> = z.object({
  token,
  response: credentialJson<RegistrationResponseJSON>(),
  name: z.string().trim().min(1).max(100).optional(),
})

type Status = { status: boolean }

/** The endpoints that sign up with a passkey. */
export type SignUpEndpoints = {
  readonly requestPasskeySignUp: Endpoint<
    '/passkey/request-sign-up',
    'POST',
    typeof requestBody,
    undefined,
    Status
  >
  readonly passkeySignUpOptions: Endpoint<
    '/passkey/sign-up-options',
    'POST',
    typeof optionsBody,
    undefined,
    PublicKeyCredentialCreationOptionsJSON
  >
  readonly signUpPasskey: Endpoint<
    '/sign-up/passkey',
    'POST',
    typeof signUpBody,
    undefined,
    SessionData | SignInChallenge
  >
}

/** Takes one of the address's links for this hour. Each is a claim that only one request wins. */
async function takeLink(ctx: EndpointContext, email: string): Promise<boolean> {
  const hour = Math.floor(ctx.context.now().getTime() / (HOUR * 1000))
  for (let slot = 0; slot < MAX_LINKS; slot++)
    if (await claimOnce(ctx.context, PURPOSE, `${email}:${hour}:${slot}`, HOUR)) return true
  return false
}

interface Applicant {
  readonly email: string
  readonly name: string | undefined
}

/**
 * Who a link was sent to. An address that already has a proven account can't sign up again.
 * Saying so is safe here, because only the owner of the inbox has the token.
 * @throws AuthwardError INVALID_TOKEN or USER_ALREADY_EXISTS
 */
async function applicantOf(ctx: EndpointContext, link: string): Promise<Applicant> {
  const subject = await peekToken(ctx.context, PURPOSE, link)
  if (subject === null) throw new AuthwardError('INVALID_TOKEN')
  const { email, name } = JSON.parse(subject) as { email: string; name?: string }
  const existing = await findUserByEmail(ctx.context.store, email)
  if (existing?.emailVerified) throw new AuthwardError('USER_ALREADY_EXISTS')
  return { email, name }
}

/** The user handle for a sign-up. The user has no id yet, so it comes from the secret link. */
async function handleFor(link: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8ToBytes(`passkey-handle:${link}`))
  return bytesToBase64Url(new Uint8Array(digest))
}

/** Builds the endpoints that make an account from a proven email and a passkey. */
export function signUpEndpoints(settings: ResolvedPasskey): SignUpEndpoints {
  const enabled = (): NonNullable<ResolvedPasskey['signUp']> => {
    if (!settings.signUp) throw new AuthwardError('FEATURE_DISABLED')
    return settings.signUp
  }
  return {
    /** Emails a link to sign up with a passkey. The answer never says whether an account exists. */
    requestPasskeySignUp: createEndpoint(
      '/passkey/request-sign-up',
      { method: 'POST', body: requestBody },
      async (ctx): Promise<Status> => {
        const signUp = enabled()
        const email = normalizeEmail(ctx.body.email)
        if (!(await takeLink(ctx, email))) return { status: true }
        const existing = await findUserByEmail(ctx.context.store, email)
        const subject = JSON.stringify({ email, name: ctx.body.name })
        const link = await issueToken(ctx.context, PURPOSE, subject, signUp.expiresIn)
        const page = new URL(signUp.url, authUrl(ctx, '/')).toString()
        const data = {
          email,
          url: withQuery(page, { token: link }),
          token: link,
          existingUser: existing?.emailVerified === true,
        }
        await ctx.context.background('passkey sendLink', () => signUp.sendLink(data, ctx.request))
        return { status: true }
      },
    ),
    /** WebAuthn options for the passkey of a new account. */
    passkeySignUpOptions: createEndpoint(
      '/passkey/sign-up-options',
      { method: 'POST', body: optionsBody },
      async (ctx): Promise<PublicKeyCredentialCreationOptionsJSON> => {
        enabled()
        const { email, name } = await applicantOf(ctx, ctx.body.token)
        const userHandle = await handleFor(ctx.body.token)
        return creationOptions(ctx, settings, 'sign-up', {
          subject: userHandle,
          email,
          name: name ?? email,
          userHandle,
          existing: [],
        })
      },
    ),
    /** Creates the account with its first passkey, and signs in. The link works once. */
    signUpPasskey: createEndpoint(
      '/sign-up/passkey',
      { method: 'POST', body: signUpBody },
      async (ctx): Promise<SessionData | SignInChallenge> => {
        enabled()
        const { token: link, response, name: label } = ctx.body
        const { email, name } = await applicantOf(ctx, link)
        const userHandle = await handleFor(link)
        const info = await checkCreation(ctx, settings, 'sign-up', userHandle, response)
        if (await isStored(ctx, info.credential.id))
          throw passkeyError('PASSKEY_VERIFICATION_FAILED')
        if ((await consumeToken(ctx.context, PURPOSE, link)) === null)
          throw new AuthwardError('INVALID_TOKEN')
        const { user } = await passwordlessUser(ctx, { email, name, method: 'passkey' })
        await savePasskey(ctx, info, { userId: user.id, userHandle, name: label ?? null })
        return completeSignIn(ctx, user, 'passkey', { multiFactor: info.userVerified })
      },
    ),
  }
}
