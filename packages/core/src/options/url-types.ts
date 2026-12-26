/** What `baseURL` and `trustedOrigins` functions receive about the call. */
export interface OriginInput {
  /** The HTTP request, or `undefined` for an `auth.api` call without one. */
  readonly request: Request | undefined
  readonly headers: Headers
}

/** A `baseURL` picked from the request, among hosts you allow. */
export interface AllowedBaseURLs {
  /**
   * Origins the auth server may answer as, such as `https://app.example.com` or
   * `https://*.example.com`. A request on any other host uses `fallback`.
   */
  readonly allowed: readonly string[]
  /** The origin used for every other request, and for calls with no request. */
  readonly fallback: string
}

/**
 * Works out the public origin of one call, for apps with customer domains. Look the host up
 * in your own data. Never return a host just because the request named it: emailed links are
 * built from this value.
 */
export type BaseURLResolver = (
  input: OriginInput,
) => string | undefined | Promise<string | undefined>

/** Works out the trusted origins of one call, for example from a table of customer domains. */
export type TrustedOriginsResolver = (
  input: OriginInput,
) => readonly string[] | Promise<readonly string[]>

/** The URL settings after validation. */
export interface ResolvedUrls {
  /** The fixed origin, or the fallback when it depends on the request. */
  readonly baseURL: string | undefined
  /** Set when `baseURL` depends on the request. */
  readonly baseURLFor: AllowedBaseURLs | BaseURLResolver | undefined
  /** The fixed trusted origins and patterns. */
  readonly trustedOrigins: readonly string[]
  /** Set when `trustedOrigins` is a function. */
  readonly trustedOriginsFor: TrustedOriginsResolver | undefined
}
