/** An error the helpers return, in the client's `{ data, error }` shape. */
export interface PasskeyClientError {
  readonly status: number
  readonly code: string
  readonly message: string
}

/** What every helper resolves to, the same as any call of `@authward/client`. It never throws. */
export type PasskeyResult<T> =
  | { readonly data: T | null; readonly error: null }
  | { readonly data: null; readonly error: PasskeyClientError }

/** The parts of an auth client the helpers use. */
export interface PasskeyAuthClient {
  readonly $fetch: <T>(request: {
    readonly path: string
    readonly method: 'GET' | 'POST'
    readonly body?: unknown
    readonly query?: Readonly<Record<string, string>>
  }) => Promise<PasskeyResult<T>>
  readonly $session: { refetch(): Promise<void> }
}

/** The browser prompt was cancelled or failed. */
export const promptError = (
  error: unknown,
): { readonly data: null; readonly error: PasskeyClientError } => ({
  data: null,
  error: {
    status: 0,
    code: 'PASSKEY_PROMPT_FAILED',
    message: error instanceof Error ? error.message : 'The passkey prompt failed.',
  },
})

/** A result whose data is there when it has no error. */
export type Loaded<T> =
  | { readonly data: T; readonly error: null }
  | { readonly data: null; readonly error: PasskeyClientError }

/** Calls a route whose answer the browser prompt needs, and treats an empty answer as an error. */
export async function load<T>(
  client: PasskeyAuthClient,
  request: Parameters<PasskeyAuthClient['$fetch']>[0],
): Promise<Loaded<T>> {
  const result = await client.$fetch<T>(request)
  if (result.error) return result
  if (result.data !== null) return { data: result.data, error: null }
  const message = 'The server sent an empty answer.'
  return { data: null, error: { status: 0, code: 'EMPTY_RESPONSE', message } }
}
