/**
 * @authward/adonisjs: AdonisJS integration. Serves the auth routes, reads the session
 * into `ctx.authward` and guards routes.
 * @packageDocumentation
 */
export {
  type AuthContext,
  type AuthHandlerOptions,
  authHandler,
  type HasHandler,
  requireSession,
  sessionMiddleware,
} from './handlers'
