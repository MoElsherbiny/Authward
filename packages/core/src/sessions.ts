/** Sessions, their cookies and who is calling. Re-exported from the package root. */

export {
  CLIENT_IP_HEADERS,
  clientIpOf,
  getClientIp,
  getUserAgent,
} from './session/client-ip'
export { setConnectionAddress } from './session/connection-address'
export {
  type GetSessionOptions,
  getCurrentSession,
  requireSession,
  toSessionData,
} from './session/current-session'
export { isIpAddress } from './session/ip-address'
export type { NewSession, SessionRepository } from './session/repository'
export {
  type CookieContext,
  clearSessionCookies,
  cookiesFor,
  flowCookie,
  readCookie,
  readSessionToken,
  setSessionCookie,
} from './session/session-cookies'
export type { PublicSession, PublicUser, SessionData } from './session/session-data'
export type {
  CreatedSession,
  CreateSessionOptions,
  InitialSessionFields,
  NewSessionInput,
  SessionManager,
  SessionMeta,
} from './session/session-manager'
export { rotateSession, sessionMeta, startSession } from './session/start-session'
export { createSessionToken, hashToken, SESSION_TOKEN_BYTES } from './session/token'
