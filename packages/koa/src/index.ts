/**
 * @authward/koa: Koa integration. Serves the auth routes, reads the session into
 * `ctx.state` and guards routes.
 * @packageDocumentation
 */
export {
  type AuthState,
  authMiddleware,
  type HasHandler,
  type KoaAuthOptions,
  requireSession,
  sessionMiddleware,
} from './middleware'
