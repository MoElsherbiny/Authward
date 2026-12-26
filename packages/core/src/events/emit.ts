import type { EndpointContext } from '../http/endpoint'
import { knownRequestId } from '../http/request-id'
import { clientIpOf, getUserAgent } from '../session/client-ip'
import type { EmitInput } from './types'

/** The part of an endpoint context `emitEvent` needs. */
export type EmitContext = Pick<EndpointContext, 'context'> &
  Partial<Pick<EndpointContext, 'headers' | 'request'>>

/**
 * Emits an event from an endpoint, filling in the time, client IP, user agent and
 * request id.
 * @example
 * await emitEvent(ctx, { type: 'password.changed', userId: user.id })
 */
export async function emitEvent(ctx: EmitContext, input: EmitInput): Promise<void> {
  const { context } = ctx
  const headers = ctx.headers ?? ctx.request?.headers ?? new Headers()
  await context.events.emit(
    {
      ...input,
      ipAddress: input.ipAddress ?? clientIpOf(ctx),
      userAgent: input.userAgent ?? getUserAgent(headers),
      requestId: input.requestId ?? knownRequestId(ctx.request),
      at: context.now(),
    },
    context,
  )
}
