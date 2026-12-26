/**
 * Social sign-in and OAuth: the endpoints, the provider types and the helpers that
 * providers and plugins build on. Re-exported from the package root.
 */
export {
  type LinkedAccount,
  linkSocial,
  listAccounts,
  type UnlinkResult,
  unlinkAccount,
} from './endpoints/social/accounts'
export { callbackOAuth, callbackOAuthPost } from './endpoints/social/callback'
export { errorPage } from './endpoints/social/error-page'
export type {
  AccountBody,
  CallbackInput,
  IdTokenInput,
  LinkSocialBody,
  SignInSocialBody,
  UnlinkAccountBody,
} from './endpoints/social/schemas'
export {
  type SignInSocialResult,
  type SocialRedirect,
  signInSocial,
} from './endpoints/social/sign-in-social'
export { type AccessTokenResult, getAccessToken, refreshToken } from './endpoints/social/tokens'
export { discoverEndpoints } from './oauth/discovery'
export { type OAuthFailure, reportOAuthFailure } from './oauth/failure'
export {
  completeOAuth,
  redirectURIFor,
  type StartOptions,
  startOAuth,
} from './oauth/flow'
export { type FetchFn, fetchJson } from './oauth/http'
export { claimTrue, clearJwksCache } from './oauth/id-token'
export {
  linkToUser,
  type ProviderSignIn,
  type ProviderUser,
  userForProfile,
} from './oauth/link-user'
export { openProviderProof } from './oauth/proof'
export {
  checkHost,
  defaultResolveHost,
  dohAddresses,
  type HostCheck,
  isPrivateAddress,
  type ResolveHost,
} from './oauth/public-address'
export { isPublicHttpsUrl } from './oauth/public-url'
export { consumeOAuthState, type OAuthState } from './oauth/state'
export type {
  IdTokenClaims,
  OAuthProfile,
  OAuthProvider,
  OAuthTokens,
  ProfileInput,
  ProviderEndpoints,
  ProviderOptions,
  RevokeInput,
} from './oauth/types'
export type {
  AccountLinkingOptions,
  OAuthProxyOptions,
  ResolvedOAuthProxy,
  SocialOptions,
} from './options/social-types'
