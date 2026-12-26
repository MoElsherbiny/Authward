/**
 * The built-in endpoints and their input types. Re-exported from the package root.
 */

export type { PurgeResult } from './credentials/purge'
export { coreEndpoints } from './endpoints/core-endpoints'
export { changeEmail } from './endpoints/email-password/change-email'
export {
  confirmEmailChange,
  confirmEmailChangePost,
} from './endpoints/email-password/change-email-confirm'
export { changePassword } from './endpoints/email-password/change-password'
export {
  type ConfirmPasswordBody,
  confirmPassword,
} from './endpoints/email-password/confirm-password'
export {
  type CancelDeletionResult,
  cancelUserDeletion,
  type DeletionStatus,
  deletionStatus,
  purgeExpiredData,
} from './endpoints/email-password/delete-schedule'
export {
  deleteUser,
  deleteUserCallback,
  deleteUserCallbackPost,
} from './endpoints/email-password/delete-user'
export type { EmailLinkAction, EmailLinkResult } from './endpoints/email-password/email-link'
export {
  confirmIdentity,
  type DeleteUserResult,
  type DeletionOutcome,
  type StatusResult,
} from './endpoints/email-password/guards'
export {
  requestPasswordReset,
  resetPassword,
  resetPasswordCallback,
} from './endpoints/email-password/reset-password'
export type {
  ChangeEmailBody,
  ChangePasswordBody,
  DeleteUserBody,
  EmailBody,
  RequestResetBody,
  ResetCallbackQuery,
  ResetPasswordBody,
  SetPasswordBody,
  SignInBody,
  SignUpBody,
  TokenQuery,
} from './endpoints/email-password/schemas'
export { setPassword } from './endpoints/email-password/set-password'
export { signInEmail } from './endpoints/email-password/sign-in'
export { type SignUpResult, signUpEmail } from './endpoints/email-password/sign-up'
export {
  sendVerificationEmail,
  verifyEmail,
  verifyEmailPost,
} from './endpoints/email-password/verify-email'
export {
  type KeyedRows,
  type ResealBody,
  type ResealedColumn,
  type ResealReport,
  resealSecrets,
} from './endpoints/maintenance/reseal'
export { type OkResult, ok } from './endpoints/ok'
export { type CheckState, type ReadyResult, ready } from './endpoints/ready'
export { getSession } from './endpoints/session/get-session'
export { listSessions } from './endpoints/session/list-sessions'
export {
  revokeOtherSessions,
  revokeSession,
  revokeSessions,
  type SuccessResult,
} from './endpoints/session/revoke'
export type {
  GetSessionQuery,
  GetSessionQueryOutput,
  RevokeSessionBody,
} from './endpoints/session/schemas'
export { signOut } from './endpoints/session/sign-out'
export {
  type SetSessionFieldsBody,
  setSessionFields,
  type UpdateSessionBody,
  type UpdateSessionResult,
  updateSession,
} from './endpoints/session/update-session'
export { type UiConfig, uiConfig } from './endpoints/ui-config'
export {
  type UpdateUserBody,
  type UpdateUserResult,
  updateUser,
} from './endpoints/user/update-user'
