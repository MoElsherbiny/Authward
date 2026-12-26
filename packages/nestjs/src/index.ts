/**
 * @authward/nestjs: a NestJS module that serves Authward routes, a guard for routes that need
 * a signed-in user, and decorators for the user and for public routes.
 * @packageDocumentation
 */
export type { GuardedSession } from './context'
export { CurrentSession, CurrentUser, Public } from './decorators'
export {
  AuthwardModule,
  type AuthwardModuleAsyncOptions,
  type AuthwardModuleOptions,
} from './module'
export {
  createSessionGuard,
  type GuardedRequest,
  SessionGuard,
  type SessionReader,
} from './session-guard'
export { AUTHWARD } from './tokens'
