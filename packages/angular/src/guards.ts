import { inject } from '@angular/core'
import {
  type CanActivateChildFn,
  type CanActivateFn,
  type CanMatchFn,
  Router,
  type UrlSegment,
  type UrlTree,
} from '@angular/router'
import { AUTH_CLIENT, AUTHWARD_CONFIG } from './provide'
import { sessionReady } from './session'

/** A guard that works as `canActivate`, `canActivateChild` and `canMatch`. */
export type AuthRouteGuard = CanActivateFn & CanActivateChildFn & CanMatchFn

/** Options for {@link requireSession} and {@link requireGuest}. */
export interface GuardOptions {
  /** Where to send people instead of the configured default. A path inside the app. */
  readonly redirectTo?: string
}

function attemptedUrl(second: unknown): string {
  if (Array.isArray(second)) {
    return `/${(second as UrlSegment[]).map((segment) => segment.path).join('/')}`
  }
  const url = (second as { url?: unknown } | undefined)?.url
  return typeof url === 'string' ? url : '/'
}

function safePath(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//')) {
    throw new Error('Authward: redirectTo must be a path inside the app, like /sign-in')
  }
  return value
}

/**
 * Lets the route through only when someone is signed in. Otherwise it goes to the sign-in
 * page with `?redirectTo=` set to the page they asked for. A session that fails to load
 * counts as signed out.
 * @example
 * { path: 'account', component: Account, canActivate: [requireSession()] }
 */
export function requireSession(options: GuardOptions = {}): AuthRouteGuard {
  const redirect = options.redirectTo === undefined ? undefined : safePath(options.redirectTo)
  return async (_route: unknown, second?: unknown): Promise<boolean | UrlTree> => {
    const client = inject(AUTH_CLIENT)
    const config = inject(AUTHWARD_CONFIG)
    const router = inject(Router)
    const state = await sessionReady(client.$session)
    if (state.data) return true
    return router.createUrlTree([redirect ?? config.signInPath], {
      queryParams: { redirectTo: attemptedUrl(second) },
    })
  }
}

/**
 * Lets the route through only when nobody is signed in, such as the sign-in page.
 * Signed-in people go to the home path.
 */
export function requireGuest(options: GuardOptions = {}): AuthRouteGuard {
  const redirect = options.redirectTo === undefined ? undefined : safePath(options.redirectTo)
  return async (): Promise<boolean | UrlTree> => {
    const client = inject(AUTH_CLIENT)
    const config = inject(AUTHWARD_CONFIG)
    const router = inject(Router)
    const state = await sessionReady(client.$session)
    return state.data ? router.parseUrl(redirect ?? config.homePath) : true
  }
}
