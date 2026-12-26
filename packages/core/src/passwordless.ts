/**
 * Building blocks for passwordless sign-in plugins, such as magic links and one-time codes:
 * find or create the user for a proven email, and set a new password after a proof.
 * Re-exported from the package root.
 */

export { createCredentialAccount, findCredentialAccount } from './credentials/accounts'
export { readAdditionalInput } from './credentials/additional-input'
export { type DeleteUserSettings, deleteUserData } from './credentials/delete-user'
export { sendVerification } from './credentials/notify'
export {
  type PasswordlessUser,
  type PasswordlessUserInput,
  passwordlessUser,
} from './credentials/passwordless-user'
export { ERASED_USER, erasePersonalRows } from './credentials/personal-rows'
export { purgeExpired } from './credentials/purge'
export { requireRecentIdentity } from './credentials/recent-identity'
export { type RegisterInput, registerWithPassword } from './credentials/register'
export { SCHEDULED_DELETE } from './credentials/scheduled-delete'
export { claimUnverifiedUser, removeCredentials } from './credentials/unproven'
export { verifyPassword } from './credentials/verify'
export { rememberLinkRequest } from './endpoints/email-password/email-link'
export {
  applyPasswordReset,
  type PasswordResetOptions,
} from './endpoints/email-password/reset-password'
export { imageUrl } from './endpoints/email-password/schemas'
export { claimSignInAttempt, clearFailedSignIns, mayEmail } from './sign-in/lockout'
export {
  checkPasswordSignIn,
  finishPasswordSignIn,
  type PasswordSignInInput,
} from './sign-in/password-sign-in'
export {
  isFreshSession,
  markIdentityConfirmed,
  markSteppedUp,
  steppedUpWithin,
} from './sign-in/step-up'
export { revokeUserTokens } from './verification/user-tokens'
