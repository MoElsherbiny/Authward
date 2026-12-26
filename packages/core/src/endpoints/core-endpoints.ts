import { changeEmail } from './email-password/change-email'
import { confirmEmailChange, confirmEmailChangePost } from './email-password/change-email-confirm'
import { changePassword } from './email-password/change-password'
import { confirmPassword } from './email-password/confirm-password'
import {
  cancelUserDeletion,
  deletionStatus,
  purgeExpiredData,
} from './email-password/delete-schedule'
import {
  deleteUser,
  deleteUserCallback,
  deleteUserCallbackPost,
} from './email-password/delete-user'
import {
  requestPasswordReset,
  resetPassword,
  resetPasswordCallback,
} from './email-password/reset-password'
import { setPassword } from './email-password/set-password'
import { signInEmail } from './email-password/sign-in'
import { signUpEmail } from './email-password/sign-up'
import { sendVerificationEmail, verifyEmail, verifyEmailPost } from './email-password/verify-email'
import { resealSecrets } from './maintenance/reseal'
import { ok } from './ok'
import { ready } from './ready'
import { getSession } from './session/get-session'
import { listSessions } from './session/list-sessions'
import { revokeOtherSessions, revokeSession, revokeSessions } from './session/revoke'
import { signOut } from './session/sign-out'
import { setSessionFields, updateSession } from './session/update-session'
import { linkSocial, listAccounts, unlinkAccount } from './social/accounts'
import { callbackOAuth, callbackOAuthPost } from './social/callback'
import { errorPage } from './social/error-page'
import { signInSocial } from './social/sign-in-social'
import { getAccessToken, refreshToken } from './social/tokens'
import { uiConfig } from './ui-config'
import { updateUser } from './user/update-user'

/**
 * The endpoints every Authward instance has. Email and password endpoints are always
 * listed and answer `FEATURE_DISABLED` until their option is on. Social endpoints answer
 * `PROVIDER_NOT_FOUND` until a provider is configured.
 */
export const coreEndpoints: {
  readonly ok: typeof ok
  readonly ready: typeof ready
  readonly getSession: typeof getSession
  readonly listSessions: typeof listSessions
  readonly revokeSession: typeof revokeSession
  readonly revokeSessions: typeof revokeSessions
  readonly revokeOtherSessions: typeof revokeOtherSessions
  readonly signOut: typeof signOut
  readonly updateSession: typeof updateSession
  readonly setSessionFields: typeof setSessionFields
  readonly signUpEmail: typeof signUpEmail
  readonly signInEmail: typeof signInEmail
  readonly sendVerificationEmail: typeof sendVerificationEmail
  readonly verifyEmail: typeof verifyEmail
  readonly verifyEmailPost: typeof verifyEmailPost
  readonly requestPasswordReset: typeof requestPasswordReset
  readonly resetPasswordCallback: typeof resetPasswordCallback
  readonly resetPassword: typeof resetPassword
  readonly setPassword: typeof setPassword
  readonly changePassword: typeof changePassword
  readonly confirmPassword: typeof confirmPassword
  readonly changeEmail: typeof changeEmail
  readonly confirmEmailChange: typeof confirmEmailChange
  readonly confirmEmailChangePost: typeof confirmEmailChangePost
  readonly updateUser: typeof updateUser
  readonly deleteUser: typeof deleteUser
  readonly deleteUserCallback: typeof deleteUserCallback
  readonly deleteUserCallbackPost: typeof deleteUserCallbackPost
  readonly deletionStatus: typeof deletionStatus
  readonly cancelUserDeletion: typeof cancelUserDeletion
  readonly purgeExpired: typeof purgeExpiredData
  readonly resealSecrets: typeof resealSecrets
  readonly signInSocial: typeof signInSocial
  readonly callbackOAuth: typeof callbackOAuth
  readonly callbackOAuthPost: typeof callbackOAuthPost
  readonly linkSocial: typeof linkSocial
  readonly unlinkAccount: typeof unlinkAccount
  readonly listAccounts: typeof listAccounts
  readonly getAccessToken: typeof getAccessToken
  readonly refreshToken: typeof refreshToken
  readonly errorPage: typeof errorPage
  readonly uiConfig: typeof uiConfig
} = {
  ok,
  ready,
  getSession,
  listSessions,
  revokeSession,
  revokeSessions,
  revokeOtherSessions,
  signOut,
  updateSession,
  setSessionFields,
  signUpEmail,
  signInEmail,
  sendVerificationEmail,
  verifyEmail,
  verifyEmailPost,
  requestPasswordReset,
  resetPasswordCallback,
  resetPassword,
  setPassword,
  changePassword,
  confirmPassword,
  changeEmail,
  confirmEmailChange,
  confirmEmailChangePost,
  updateUser,
  deleteUser,
  deleteUserCallback,
  deleteUserCallbackPost,
  deletionStatus,
  cancelUserDeletion,
  purgeExpired: purgeExpiredData,
  resealSecrets,
  signInSocial,
  callbackOAuth,
  callbackOAuthPost,
  linkSocial,
  unlinkAccount,
  listAccounts,
  getAccessToken,
  refreshToken,
  errorPage,
  uiConfig,
}
