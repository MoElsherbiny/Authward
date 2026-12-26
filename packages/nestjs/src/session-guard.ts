import { readSession } from '@authward/core'
import { fromNodeHeaders, type NodeRequest } from '@authward/node'
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { canSetCookies, sendCookies, sourceOf } from './context'
import { isPublic } from './decorators'
import { AUTHWARD } from './tokens'

/** Anything that can read a session, such as the result of `createAuth`. */
export interface SessionReader {
  readonly api: object
}

/** Request fields the guard fills in. */
export type GuardedRequest = NodeRequest & { session?: unknown; user?: unknown }

async function admit(auth: SessionReader, context: ExecutionContext): Promise<boolean> {
  const { carrier, headers, reply } = sourceOf(context)
  const open = isPublic(context)
  if (!carrier || !headers) {
    if (open) return true
    throw new UnauthorizedException()
  }
  const { data, cookies } = await readSession(auth, fromNodeHeaders(headers), {
    canSetCookies: canSetCookies(reply),
  })
  sendCookies(reply, cookies)
  // Always written, so a reused WebSocket client never keeps an earlier user.
  carrier.session = data?.session ?? null
  carrier.user = data?.user ?? null
  if (!data && !open) throw new UnauthorizedException()
  return true
}

/**
 * Lets signed-in requests through and puts `session` and `user` on the request. Others get 401,
 * except on routes marked with `@Public()`. It takes the instance from `AuthwardModule`, and
 * works for controllers, GraphQL resolvers and Socket.IO gateways.
 * @example
 * // On one route or controller:
 * @UseGuards(SessionGuard)
 * // Or on every route:
 * providers: [{ provide: APP_GUARD, useClass: SessionGuard }]
 */
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: SessionReader) {}

  /** Checks one call. */
  canActivate(context: ExecutionContext): Promise<boolean> {
    return admit(this.auth, context)
  }
}
// Decorators called by hand, so the build needs no decorator settings.
Injectable()(SessionGuard)
Inject(AUTHWARD)(SessionGuard, undefined, 0)

/**
 * Makes a {@link SessionGuard} for an instance you import, without dependency injection.
 * @example
 * const SignedIn = createSessionGuard(auth)
 * @UseGuards(SignedIn)
 */
export function createSessionGuard(auth: SessionReader): new () => CanActivate {
  // Many Nest 11 releases skip a guard class that has no name, which would leave the route open.
  class InstanceSessionGuard implements CanActivate {
    canActivate(context: ExecutionContext): Promise<boolean> {
      return admit(auth, context)
    }
  }
  return InstanceSessionGuard
}
