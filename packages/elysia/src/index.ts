/**
 * @authward/elysia: Elysia integration for Bun and Node.js. Serves the auth routes,
 * adds the session to the context and guards routes.
 * @packageDocumentation
 */
export {
  type AuthContext,
  authHandler,
  type HasHandler,
  type ResolverContext,
  requireSession,
  sessionResolver,
} from './handlers'
