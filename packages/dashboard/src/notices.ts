import { notice } from './components'
import type { SafeHtml } from './html'

/** What a finished action says. Only these fixed lines are ever shown, never input. */
const DONE: Readonly<Record<string, string>> = {
  banned: 'The user is banned and signed out everywhere.',
  unbanned: 'The ban is lifted.',
  'role-set': 'The role is saved.',
  'sessions-revoked': 'Every session of that user has ended.',
  'session-revoked': 'That session has ended.',
  removed: 'The user and their data are deleted.',
  'log-valid': 'The audit log is complete and unchanged.',
  replayed: 'The delivery is on its way again.',
  'stepped-up': 'Confirmed. You can use the dashboard now.',
}

/** What a refused action says, by Authward error code. */
const REFUSED: Readonly<Record<string, string>> = {
  ADMIN_PERMISSION_DENIED: 'Your role does not allow that, or that user has a stronger role.',
  CANNOT_ACT_ON_SELF: 'You cannot do that to your own account.',
  ADMIN_USER_NOT_FOUND: 'That user no longer exists.',
  STEP_UP_REQUIRED: 'Confirm it is you with your second factor first.',
  SESSION_NOT_FRESH: 'Sign in again to do that.',
  INVALID_TWO_FACTOR_CODE: 'That code is not right. Try again.',
  TWO_FACTOR_NOT_ENABLED: 'Turn on two-factor sign-in for your account first.',
  TOO_MANY_REQUESTS: 'Too many tries. Wait a few minutes and try again.',
  VALIDATION_ERROR: 'Something in the form is not right. Check it and try again.',
  INVALID_FORM: 'The form expired. Reload the page and try again.',
  CONFIRMATION_MISMATCH: 'Type the email address exactly to confirm.',
  IMPERSONATION_FORBIDDEN: 'Stop impersonating before using the dashboard.',
  AUDIT_LOG_INVALID:
    'The audit log was changed. auth.api.verifyAuditLog() lists the rows that do not check out.',
  WEBHOOK_NOT_FOUND: 'That delivery no longer exists.',
  WEBHOOK_DELIVERY_IN_PROGRESS: 'That delivery is being sent right now. Try again in a minute.',
  INVALID_ORIGIN: 'The form expired. Reload the page and try again.',
}

/** The line to show for a `done` or `error` query value, or nothing. */
export function noticeFor(url: URL): SafeHtml | '' {
  const done = url.searchParams.get('done')
  if (done && Object.hasOwn(DONE, done)) return notice(DONE[done] as string, 'ok')
  const error = url.searchParams.get('error')
  if (error === null) return ''
  const text = Object.hasOwn(REFUSED, error)
    ? (REFUSED[error] as string)
    : 'That did not work. Try again.'
  return notice(text, 'bad')
}
