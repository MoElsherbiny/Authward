/**
 * @authward/core: the framework-agnostic engine. It runs anywhere the Web
 * standards `Request`, `Response` and `crypto.subtle` exist.
 */

export {
  type AuthCookie,
  type AuthCookies,
  getAuthCookies,
  useSecureCookies,
} from './cookies/auth-cookies'
export { type CookieAttributes, parseCookies, serializeCookie } from './cookies/cookie-header'
export {
  forEachSetCookie,
  type ParsedSetCookie,
  parseSetCookie,
  type SetCookieOptions,
} from './cookies/set-cookie'
export { signValue, verifySignedValue } from './cookies/signing'
export {
  type Auth,
  type AuthEndpoints,
  createAuth,
  type PluginEndpoints,
  type SessionExtras,
} from './create-auth'
export {
  CREDENTIAL_PROVIDER,
  findUserByEmail,
  findUserById,
  normalizeEmail,
} from './credentials/accounts'
export { timingSafeEqual } from './crypto/constant-time'
export {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToHex,
  bytesToUtf8,
  utf8ToBytes,
} from './crypto/encoding'
export { createKeyring, type KeyPurpose, type Keyring } from './crypto/keyring'
export {
  createIdGenerator,
  type IdStrategy,
  idKindOf,
  randomBytes,
  randomString,
} from './crypto/random'
export { type ScryptParams, scrypt } from './crypto/scrypt'
export {
  type HasKeyring,
  keyedHash,
  keyedHashes,
  type OpenedValue,
  openSealed,
  seal,
  unseal,
} from './crypto/sealed'
export { checkOrigin, type OriginCheckInput } from './csrf/origin-check'
export {
  type AdditionalField,
  customiseSchema,
  type ModelCustomisation,
  type SchemaCustomisation,
} from './domain/customise-schema'
export { type CoreErrorCode, DEFAULT_MESSAGES, ERROR_CODES } from './domain/error-codes'
export { AuthwardError, type ErrorBody, type ErrorIssue, isAuthwardError } from './domain/errors'
export { mergeSchemas, type SchemaSource } from './domain/merge-schema'
export type { Account, Session, User, Verification } from './domain/models'
export { reviveDates, toPublicRecord } from './domain/public-record'
export {
  coreSchema,
  type FieldDefinition,
  type FieldType,
  type ModelDefinition,
  type PersonalField,
  type SchemaDescription,
} from './domain/schema'
export {
  isKeyColumn,
  type TableKey,
  tableKeys,
  withSingleCascades,
} from './domain/table-keys'
export {
  type ColumnDefinition,
  type CompositeKey,
  keyName,
  type TableDefinition,
  toTables,
} from './domain/tables'
export * from './endpoint-exports'
export { type EmitContext, emitEvent } from './events/emit'
export { createEventBus, type EventBus } from './events/event-bus'
export type { AuthEvent, AuthEventType, EmitInput, EventListener } from './events/types'
export type {
  ApiCallOptions,
  ApiInput,
  ApiMethod,
  ApiResultWithHeaders,
  EndpointResult,
  InferApi,
} from './http/api-types'
export { authOrigin, authUrl, checkCallbackURL, withQuery } from './http/callback-url'
export {
  type AnyEndpoint,
  createEndpoint,
  type Endpoint,
  type EndpointConfig,
  type EndpointContext,
  type EndpointRecord,
  type HttpMethod,
  isRedirect,
  type Redirect,
  type RedirectStatus,
} from './http/endpoint'
export type {
  InferSession,
  InferSessionData,
  InferSignUpFields,
  InferUser,
} from './http/infer-types'
export { pathMatches } from './http/path-match'
export { readTextLimited } from './http/read-limited'
export {
  addSessionCookies,
  missingCookies,
  type ReadSessionOptions,
  readSession,
  type SessionRead,
} from './http/read-session'
export {
  createLogger,
  jsonSink,
  type Logger,
  type LoggerOptions,
  type LogLevel,
  type LogSink,
} from './logger/logger'
export { REDACTED, redact, redactText } from './logger/redact'
export {
  checkNewPassword,
  checkPasswordLength,
  type NewPasswordInput,
} from './password/check-new-password'
export {
  createScryptHasher,
  type PasswordHasher,
  type ScryptHasherOptions,
} from './password/hasher'
export { isPasswordLeaked, type LeakCheckOptions } from './password/leaked'
export { scorePassword } from './password/strength'
export * from './passwordless'
export type {
  AuthPlugin,
  PluginFields,
  PluginHook,
  PluginMiddleware,
  PluginRateLimit,
  PluginUserDeletion,
} from './plugins/types'
export { rateLimitKey } from './rate-limit/ip-key'
export { createRateLimiter, type RateLimiter } from './rate-limit/limiter'
export { STRICT_PATHS, STRICT_RULE } from './rate-limit/rules'
export type {
  PathRule,
  RateLimitHit,
  RateLimitOptions,
  RateLimitRule,
  RateLimitStorage,
  RateLimitStore,
  ResolvedRateLimit,
} from './rate-limit/types'
export type { AuthContext } from './services/context'
export type {
  AfterHook,
  AfterHookContext,
  BeforeHook,
  DatabaseHooks,
  EndpointHooks,
  HookContext,
  HookInputOverride,
  ModelHooks,
  WriteHookContext,
  WriteHooks,
} from './services/hooks'
export * from './sessions'
export * from './settings'
export { challengeUrl } from './sign-in/challenge-url'
export {
  assertNotBlocked,
  completeSignIn,
  finishChallenge,
  mayHoldSession,
} from './sign-in/gate'
export {
  CHALLENGE_TTL,
  clearPendingCookie,
  failPendingAttempt,
  failPendingSignIn,
  MAX_CHALLENGE_FAILURES,
  type PendingAttempt,
  type PendingSignIn,
  readPendingSignIn,
  reservePendingAttempt,
} from './sign-in/pending'
export type {
  SignInAttempt,
  SignInChallenge,
  SignInDecision,
  SignInGate,
  SignInMethod,
  SignInSuccess,
} from './sign-in/types'
export * from './social'
export * from './storage'
export { createInstruments, type FinishRequest, type Instruments } from './telemetry/instruments'
export { tracedAdapter } from './telemetry/traced-adapter'
export type {
  Attributes,
  AttributeValue,
  TelemetryCounter,
  TelemetryHistogram,
  TelemetryMeter,
  TelemetryOptions,
  TelemetrySpan,
  TelemetryTracer,
} from './telemetry/types'
export type { InferInput, InferOutput, StandardSchemaV1 } from './validation/standard-schema'
export { claimOnce } from './verification/claim'
export { consumeToken, issueToken, peekToken, type TokenPurpose } from './verification/tokens'
