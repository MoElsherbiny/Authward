import { AuthwardError } from '../domain/errors'
import type { AuthContext } from '../services/context'
import { contextWordsFrom, isCommonPassword, leansOnContext } from './common'
import { isPasswordLeaked } from './leaked'
import { scorePassword } from './strength'

/** What the new password check needs besides the password. */
export interface NewPasswordInput {
  /** The body field, used in error details, such as `password` or `newPassword`. */
  readonly field: string
  /** Words the password should not lean on, such as the user's name and email. */
  readonly hints: readonly string[]
  /** Hashes of the user's recent passwords, newest first. */
  readonly history?: readonly string[]
}

/**
 * Throws a validation error when the password length is out of range.
 * @throws AuthwardError VALIDATION_ERROR
 */
export function checkPasswordLength(context: AuthContext, field: string, password: string): void {
  const { minPasswordLength: min, maxPasswordLength: max } = context.resolved.emailAndPassword
  const length = Array.from(password).length
  if (length >= min && length <= max) return
  throw new AuthwardError('VALIDATION_ERROR', {
    issues: [{ path: [field], message: `Use ${min} to ${max} characters.` }],
  })
}

function guessable(context: AuthContext, password: string, hints: readonly string[]): boolean {
  const { blockCommonPasswords, contextWords } = context.resolved.emailAndPassword
  if (!blockCommonPasswords) return false
  const words = [...contextWordsFrom(hints), ...contextWords]
  return isCommonPassword(password) || leansOnContext(password, words)
}

async function reused(context: AuthContext, password: string, history: readonly string[]) {
  const { hasher, passwordHistory } = context.resolved.emailAndPassword
  for (const hash of history.slice(0, passwordHistory))
    if (await hasher.verify({ hash, password })) return true
  return false
}

/**
 * Runs every check a new password must pass: length, common and guessable passwords,
 * the minimum score, reuse of
 * recent passwords and, when turned on, the Have I Been Pwned check. A leak check
 * that cannot reach the service lets the password through and logs a warning.
 * @throws AuthwardError VALIDATION_ERROR, PASSWORD_TOO_WEAK, PASSWORD_REUSED or PASSWORD_LEAKED
 */
export async function checkNewPassword(
  context: AuthContext,
  password: string,
  input: NewPasswordInput,
): Promise<void> {
  const settings = context.resolved.emailAndPassword
  checkPasswordLength(context, input.field, password)
  if (guessable(context, password, input.hints)) throw new AuthwardError('PASSWORD_TOO_WEAK')
  if (
    settings.minPasswordScore > 0 &&
    scorePassword(password, input.hints) < settings.minPasswordScore
  )
    throw new AuthwardError('PASSWORD_TOO_WEAK')
  if (settings.passwordHistory > 0 && (await reused(context, password, input.history ?? [])))
    throw new AuthwardError('PASSWORD_REUSED')
  if (!settings.leakCheck) return
  const leaked = await isPasswordLeaked(password, settings.leakCheck)
  if (leaked === null) context.logger.warn('The leaked password check could not run.')
  if (leaked) throw new AuthwardError('PASSWORD_LEAKED')
}
