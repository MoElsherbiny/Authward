import {
  type AuthPlugin,
  AuthwardError,
  completeSignIn,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  getCurrentSession,
  type HookContext,
  pathMatches,
  randomString,
  type SessionData,
  type SignInChallenge,
} from '@authward/core'
import { PLUGIN_ERROR_CODES, pluginError } from '../shared/errors'
import { SIGN_UP_PATHS } from '../shared/sign-up-paths'
import { deleteGuest, guestOrUpgrade, UPGRADE_EVENTS, type UserRow } from './guest'

/** Options for {@link anonymous}. */
export interface AnonymousOptions {
  /** The domain of the placeholder email, `<random>@<domain>`. Default `anonymous.invalid`. */
  readonly emailDomainName?: string
  /** The name of a new anonymous user. Default `Anonymous`. */
  readonly generateName?: () => string
  /**
   * Move the anonymous user's data, such as a cart, to the account they just made. When this
   * throws, the error is logged, the sign-in goes on and the anonymous user is kept.
   */
  readonly onLinkAccount?: (data: {
    readonly anonymousUser: UserRow
    readonly newUser: UserRow
  }) => void | Promise<void>
  /** Keep the anonymous user after linking. Default false: it is deleted. */
  readonly disableDeleteAnonymousUser?: boolean
  /**
   * More paths anonymous users may not call, exact or as a prefix such as `/organization/*`.
   * Everything that changes how an account signs in is refused already.
   */
  readonly blockedPaths?: readonly string[]
}

/** The anonymous endpoints. */
export type AnonymousEndpoints = {
  readonly signInAnonymous: Endpoint<
    '/sign-in/anonymous',
    'POST',
    undefined,
    undefined,
    SessionData | SignInChallenge
  >
}

const noHeaders = (): void => undefined

/** Sensitive routes a guest may use: they turn the guest into a real user, or delete it. */
const OPEN_TO_GUESTS = new Set([
  '/delete-user',
  '/link-social',
  '/passkey/verify-registration',
  '/phone-number/verify',
])

type Caller = Pick<HookContext, 'context' | 'headers' | 'request'>

/**
 * Hands a guest's data to the account they just signed in to, then deletes the guest. A user
 * who can sign in again some other way is no longer a guest and is left alone.
 */
async function link(
  ctx: Caller,
  options: AnonymousOptions,
  previous: SessionData | null,
  newUser: UserRow,
): Promise<void> {
  const marked = (previous?.user as UserRow | undefined)?.isAnonymous === true
  if (!previous || !marked || previous.user.id === newUser.id) return
  if (newUser.isAnonymous === true) return
  const guest = await guestOrUpgrade(ctx, previous.user.id)
  if (!guest) return
  // Atomically claim the guest row before side-effects so concurrent or replayed requests abort.
  const claimed = await ctx.context.store.updateMany(
    'user',
    [
      { field: 'id', value: guest.id },
      { field: 'isAnonymous', value: true },
    ],
    { isAnonymous: false },
  )
  if (claimed !== 1) return
  const oldSession = await ctx.context.sessions.findById(previous.session.id)
  if (oldSession) await ctx.context.sessions.revoke(oldSession)
  await options.onLinkAccount?.({ anonymousUser: guest, newUser })
  if (!options.disableDeleteAnonymousUser) await deleteGuest(ctx, guest)
}

const previousSession = (ctx: Caller) =>
  getCurrentSession(
    { ...ctx, setHeader: noHeaders },
    // The renewed cookie could not be sent from here, so leave the session as it is.
    { disableCookieCache: true, disableRefresh: true },
  )

/** What `anonymous` adds to the user. */
export type AnonymousFields = {
  readonly user: { isAnonymous: boolean | null }
}

/**
 * Lets people use your app before they make an account. `signIn.anonymous()` creates a user
 * marked `isAnonymous` with a placeholder email. When they later sign up or sign in another
 * way, `onLinkAccount` moves their data and the anonymous user is deleted. When they instead
 * prove a phone number, link a provider or add a passkey, the same user stops being anonymous.
 * Until then they can't change how the account signs in.
 * @example
 * anonymous({ onLinkAccount: ({ anonymousUser, newUser }) => moveCart(anonymousUser.id, newUser.id) })
 */
export function anonymous(
  options: AnonymousOptions = {},
): AuthPlugin<AnonymousEndpoints, AnonymousFields> {
  const domain = options.emailDomainName ?? 'anonymous.invalid'
  const blockedPaths = options.blockedPaths ?? []
  /** Signs in as a new anonymous user. Linking an account later keeps their data. */
  const signInAnonymous = createEndpoint(
    '/sign-in/anonymous',
    { method: 'POST' },
    async (ctx: EndpointContext): Promise<SessionData | SignInChallenge> => {
      const current = await getCurrentSession(ctx)
      if ((current?.user as UserRow | undefined)?.isAnonymous === true)
        throw pluginError('ANONYMOUS_NOT_ALLOWED')
      const user = await ctx.context.store.create<UserRow>('user', {
        name: options.generateName?.() ?? 'Anonymous',
        email: `${randomString(24).toLowerCase()}@${domain}`,
        emailVerified: false,
        image: null,
        isAnonymous: true,
      })
      if (!user) throw pluginError('ANONYMOUS_NOT_ALLOWED')
      await emitEvent(ctx, {
        type: 'user.created',
        userId: user.id,
        detail: { method: 'anonymous' },
      })
      return completeSignIn(ctx, user, 'anonymous')
    },
  )
  return {
    id: 'anonymous',
    schema: {
      user: {
        fields: {
          isAnonymous: { type: 'boolean', required: false, defaultValue: false, input: false },
        },
      },
    },
    endpoints: { signInAnonymous },
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    rateLimit: [{ path: '/sign-in/anonymous', window: 60, max: 10 }],
    validate(_resolved, paths) {
      for (const pattern of blockedPaths)
        if (!paths.some((path) => pathMatches(pattern, path)))
          throw new AuthwardError('INVALID_OPTIONS', {
            message: `anonymous: blockedPaths lists "${pattern}", which matches no endpoint.`,
          })
    },
    async onEvent(event, context) {
      if (context && event.userId && UPGRADE_EVENTS.has(event.type))
        await guestOrUpgrade({ context }, event.userId)
    },
    signIn: {
      async onSuccess(success, ctx) {
        if (success.method === 'anonymous') return
        await link(ctx, options, await previousSession(ctx), success.user)
      },
    },
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            (ctx.config.stepUp === true && !OPEN_TO_GUESTS.has(ctx.path)) ||
            blockedPaths.some((pattern) => pathMatches(pattern, ctx.path)),
          async handler(ctx) {
            const current = await previousSession(ctx)
            const marked = (current?.user as UserRow | undefined)?.isAnonymous === true
            if (current && marked && (await guestOrUpgrade(ctx, current.user.id)))
              throw pluginError('ANONYMOUS_NOT_ALLOWED')
            return undefined
          },
        },
      ],
      after: [
        {
          matcher: (ctx) => SIGN_UP_PATHS.has(ctx.path) && ctx.method === 'POST',
          async handler(ctx) {
            const result = ctx.result as { user?: UserRow } | null
            // The account exists by now, so a failure here must not hide it from its owner.
            if (result?.user)
              await link(ctx, options, await previousSession(ctx), result.user).catch(
                (error: unknown) =>
                  ctx.context.logger.error('anonymous could not link the new account.', error),
              )
            return undefined
          },
        },
      ],
    },
  }
}
