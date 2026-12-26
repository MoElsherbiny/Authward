import type { ClientResult, Fetcher } from '@authward/client'

/** The parts of an auth client the flows use. Any `createAuthClient` result fits. */
export interface UiClient {
  readonly $fetch: Fetcher
  readonly $session?: { readonly notifyChange: () => Promise<void> } | undefined
  /**
   * Runs a call that doesn't go through `$fetch`, such as adding a passkey, and asks the
   * person to confirm it's them when the server wants that. Set by `stepUpGate`.
   */
  readonly $confirm?:
    | (<T>(task: () => Promise<ClientResult<T>>) => Promise<ClientResult<T>>)
    | undefined
}

/** Settings every flow takes. */
export interface FlowOptions {
  /** Where links in emails send people back to, such as `/dashboard`. */
  readonly callbackURL?: string | undefined
  /** Where a provider or an emailed link sends people when it fails. Default: `callbackURL`. */
  readonly errorCallbackURL?: string | undefined
  /** A clock for cooldowns, in milliseconds. Tests pass a fake one. */
  readonly now?: (() => number) | undefined
}

/** A sign-in an app runs by itself, such as in the system browser, and answers when it ended. */
export type AppSignIn = (input: string) => Promise<ClientResult<unknown>>

/** Sends a POST to an auth route. */
export function post<T>(client: UiClient, path: string, body?: unknown): Promise<ClientResult<T>> {
  return client.$fetch<T>({ path, method: 'POST', ...(body === undefined ? {} : { body }) })
}

/** Tells the session store that someone signed in or out, so views update. */
export async function sessionChanged(client: UiClient): Promise<void> {
  await client.$session?.notifyChange()
}

/** Adds `callbackURL` to a body when one was set. */
export function withCallback<T extends object>(
  body: T,
  options: FlowOptions,
  key = 'callbackURL',
): T {
  return options.callbackURL === undefined ? body : { ...body, [key]: options.callbackURL }
}

/** The body fields for a sign-in that leaves the page and comes back. */
export function returnURLs(options: FlowOptions): {
  readonly callbackURL: string
  readonly errorCallbackURL: string
} {
  const callbackURL = options.callbackURL ?? '/'
  return { callbackURL, errorCallbackURL: options.errorCallbackURL ?? callbackURL }
}

/** The provider's page from an answer, when it is a plain `https` address. */
export function httpsURL(data: { readonly url?: unknown } | null | undefined): string | null {
  const url = data?.url
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null
}

/** A list route's answer: a page of items, or a plain list. */
type ListAnswer<T> = readonly T[] | { readonly items: readonly T[]; readonly total?: number }

/** The items of an answer, and how many there are in all. */
function pageOf<T>(answer: ListAnswer<T> | null): { items: readonly T[]; total: number } {
  if (!answer) return { items: [], total: 0 }
  return 'items' in answer
    ? { items: answer.items, total: answer.total ?? 0 }
    : { items: answer, total: 0 }
}

/** The most pages one list asks for, so a wrong total can't keep it asking. */
const MAX_PAGES = 20

/** Loads a whole list, page after page, so nobody past the first page is missing from it. */
export async function fetchList<T>(
  client: UiClient,
  path: string,
  query?: Readonly<Record<string, string>>,
): Promise<ClientResult<readonly T[]>> {
  const all: T[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const next = all.length > 0 ? { ...query, offset: all.length } : query
    const result = await client.$fetch<ListAnswer<T> | null>({
      path,
      method: 'GET',
      ...(next ? { query: next } : {}),
    })
    if (result.error) return result
    const { items, total } = pageOf(result.data)
    all.push(...items)
    if (items.length === 0 || all.length >= total) break
  }
  return { data: all, error: null }
}
