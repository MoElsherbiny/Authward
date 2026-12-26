import { type AuthwardError, isAuthwardError } from '../domain/errors'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'

const MAX_TEXT = 200

/** Provider text for a log line: one short line of plain characters. */
function clean(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  return value.replace(/[^\x20-\x7e]+/g, ' ').slice(0, MAX_TEXT)
}

/** Why a provider refused a request, in its own words. Used as an error's `cause`. */
export class ProviderFailure extends Error {
  override readonly name: string = 'ProviderFailure'

  constructor(
    readonly status: number,
    /** The OAuth error code, such as `invalid_client`. */
    readonly error: string | undefined,
    readonly description: string | undefined,
  ) {
    super(`Provider answered ${status}${error ? `: ${error}` : ''}.`)
  }

  /** Reads the `error` and `error_description` of an OAuth error answer. */
  static from(status: number, body: unknown): ProviderFailure {
    const data = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
    // Some providers send an object here, such as Facebook's { error: { type, message } }.
    const nested = (typeof data.error === 'object' && data.error !== null ? data.error : {}) as {
      type?: unknown
      message?: unknown
    }
    return new ProviderFailure(
      status,
      clean(data.error) ?? clean(nested.type),
      clean(data.error_description) ?? clean(nested.message) ?? clean(data.message),
    )
  }
}

/** What {@link reportOAuthFailure} needs to know. */
export interface OAuthFailure {
  readonly providerId: string
  readonly error: unknown
  /** What the provider put in the callback, when it refused there. */
  readonly callback?: {
    readonly error?: string | undefined
    readonly error_description?: string | undefined
  }
}

function detailOf({ error, callback }: OAuthFailure): Record<string, unknown> {
  const cause = error instanceof Error ? error.cause : undefined
  const failure = cause instanceof ProviderFailure ? cause : undefined
  const reason = failure?.error ?? clean(callback?.error)
  const description = failure?.description ?? clean(callback?.error_description)
  return {
    ...(failure ? { status: failure.status } : {}),
    ...(reason ? { providerError: reason } : {}),
    ...(description ? { providerMessage: description } : {}),
    ...(cause instanceof Error && !failure ? { cause: clean(cause.message) } : {}),
  }
}

/**
 * Logs why a sign-in at a provider failed and emits `sign-in.failed`. The browser is only
 * redirected with a short code, so without this a wrong client secret would leave no trace.
 * Tokens and codes are never included.
 */
export async function reportOAuthFailure(
  ctx: EndpointContext,
  failure: OAuthFailure,
): Promise<void> {
  if (!isAuthwardError(failure.error)) return
  const error: AuthwardError = failure.error
  const line = { provider: failure.providerId, code: error.code, ...detailOf(failure) }
  if (error.status >= 500) ctx.context.logger.error('Provider sign-in failed', line)
  else ctx.context.logger.warn('Provider sign-in failed', line)
  await emitEvent(ctx, {
    type: 'sign-in.failed',
    userId: null,
    detail: { method: failure.providerId, reason: error.code },
  })
}
