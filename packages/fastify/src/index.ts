/**
 * @authward/fastify: a Fastify plugin that serves Authward routes, and a session read for
 * your own.
 * @packageDocumentation
 */
export {
  type AuthwardFastifyOptions,
  authwardFastify,
  sendWebResponse,
  toWebRequest,
} from './plugin'
export { getSession, type ServerSession } from './session'
