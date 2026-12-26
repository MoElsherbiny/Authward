import { type AppSignIn, post, type UiClient } from '../client'
import { type DeviceInfo, describeDevice } from '../device'
import { createList, type ListBase, listBaseOf } from '../list'

/** A session as the sessions list shows it. */
export interface SessionItem {
  readonly id: string
  readonly current: boolean
  readonly device: DeviceInfo
  readonly ipAddress: string | null
  readonly createdAt: Date | null
  readonly lastActiveAt: Date | null
}

interface RawSession {
  readonly id: string
  readonly userAgent?: string | null
  readonly ipAddress?: string | null
  readonly createdAt?: string | Date | null
  readonly updatedAt?: string | Date | null
}

const toDate = (value: string | Date | null | undefined): Date | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Lists the user's signed-in devices and signs them out. */
export interface SessionsFlow extends ListBase<SessionItem> {
  /** Signs out one other device. The current one is refused: sign out instead. */
  readonly revoke: (id: string) => Promise<boolean>
  /** Signs out every device except this one. */
  readonly revokeOthers: () => Promise<boolean>
}

/** Creates the sessions flow. `currentSessionId` marks this device in the list. */
export function sessionsFlow(
  client: UiClient,
  options: { readonly currentSessionId?: string | null | undefined } = {},
): SessionsFlow {
  const engine = createList<SessionItem>(async () => {
    const result = await client.$fetch<RawSession[]>({ path: '/list-sessions', method: 'GET' })
    if (result.error) return result
    const items = (result.data ?? []).map((row) => ({
      id: row.id,
      current: row.id === options.currentSessionId,
      device: describeDevice(row.userAgent),
      ipAddress: row.ipAddress ?? null,
      createdAt: toDate(row.createdAt),
      lastActiveAt: toDate(row.updatedAt),
    }))
    items.sort((a, b) => Number(b.current) - Number(a.current))
    return { data: items, error: null }
  })
  const revoke = (id: string): Promise<boolean> => {
    if (id === options.currentSessionId) {
      engine.fail('errors.currentSession')
      return Promise.resolve(false)
    }
    return engine.act(id, () => post(client, '/revoke-session', { sessionId: id }), {
      notice: 'notices.sessionRevoked',
    })
  }
  const revokeOthers = (): Promise<boolean> =>
    engine.act('*', () => post(client, '/revoke-other-sessions'), {
      notice: 'notices.sessionsRevoked',
    })
  return { ...listBaseOf(engine), revoke, revokeOthers }
}

/** A sign-in method linked to the account: a password or a social provider. */
export interface LinkedAccountItem {
  readonly id: string
  readonly providerId: string
  readonly accountId: string
}

/** Lists, links and unlinks sign-in methods. */
export interface LinkedAccountsFlow extends ListBase<LinkedAccountItem> {
  /** Removes a method. The last one is refused, so nobody locks themselves out. */
  readonly unlink: (item: LinkedAccountItem) => Promise<boolean>
  /** Starts linking a provider and returns the https address to send the browser to. */
  readonly link: (provider: string) => Promise<string | null>
}

const PROVIDER = /^[a-z0-9-]{1,64}$/

/** Settings for {@link linkedAccountsFlow}. */
export interface LinkedAccountsOptions {
  /** Where the provider sends people back. */
  readonly callbackURL?: string | undefined
  /** Connects a provider inside an app, such as `linkSocial` from `@authward/expo`. */
  readonly linkSocial?: AppSignIn | undefined
}

/** Creates the linked-accounts flow. `callbackURL` is where the provider sends people back. */
export function linkedAccountsFlow(
  client: UiClient,
  options: LinkedAccountsOptions = {},
): LinkedAccountsFlow {
  const engine = createList<LinkedAccountItem>(() =>
    client.$fetch<LinkedAccountItem[]>({ path: '/list-accounts', method: 'GET' }),
  )
  const unlink = (item: LinkedAccountItem): Promise<boolean> => {
    if (engine.get().items.length <= 1) {
      engine.fail('errors.lastSignInMethod')
      return Promise.resolve(false)
    }
    const body = { providerId: item.providerId, accountId: item.accountId }
    return engine.act(item.id, () => post(client, '/unlink-account', body), {
      notice: 'notices.accountUnlinked',
    })
  }
  const link = async (provider: string): Promise<string | null> => {
    if (!PROVIDER.test(provider)) return null
    const { linkSocial } = options
    if (linkSocial) {
      await engine.act(provider, () => linkSocial(provider), {})
      return null
    }
    let url: string | null = null
    const callbackURL = options.callbackURL ?? '/'
    await engine.act(
      provider,
      async () => {
        const body = { provider, callbackURL, errorCallbackURL: callbackURL, disableRedirect: true }
        const result = await post<{ url?: string }>(client, '/link-social', body)
        url = result.data?.url && /^https:\/\//i.test(result.data.url) ? result.data.url : null
        return result
      },
      { reload: false },
    )
    return url
  }
  return { ...listBaseOf(engine), unlink, link }
}
