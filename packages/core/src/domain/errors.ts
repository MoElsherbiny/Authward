import { type CoreErrorCode, DEFAULT_MESSAGES, ERROR_CODES } from './error-codes'

/** A problem with one part of the input, such as a body field. */
export interface ErrorIssue {
  /** Where the problem is, for example `["email"]`. */
  readonly path: readonly (string | number)[]
  /** What is wrong, safe to show to users. */
  readonly message: string
}

/** Settings for a new {@link AuthwardError}. */
export interface AuthwardErrorInit {
  /** A safe message. Defaults to the standard message for core codes. */
  readonly message?: string
  /** The HTTP status. Defaults to the status for core codes, else 400. */
  readonly status?: number
  /** Field-level problems, used by validation errors. */
  readonly issues?: readonly ErrorIssue[]
  /** The underlying error. Logged, never sent to clients. */
  readonly cause?: unknown
}

/** The JSON body every error response carries. */
export interface ErrorBody {
  readonly code: string
  readonly message: string
  readonly issues?: readonly ErrorIssue[]
}

const ERROR_BRAND = Symbol.for('authward.error')

function isCoreCode(code: string): code is CoreErrorCode {
  return Object.hasOwn(ERROR_CODES, code)
}

/**
 * The one error type Authward throws. It carries a stable `code`, an HTTP `status`
 * and a `message` that is always safe to show to users.
 */
export class AuthwardError extends Error {
  /** A stable, machine-readable code such as `VALIDATION_ERROR`. */
  readonly code: string
  /** The HTTP status sent to clients. */
  readonly status: number
  /** Field-level problems, when there are any. */
  readonly issues: readonly ErrorIssue[] | undefined

  constructor(code: string, init: AuthwardErrorInit = {}) {
    const core = isCoreCode(code)
    super(init.message ?? (core ? DEFAULT_MESSAGES[code] : code), { cause: init.cause })
    this.name = 'AuthwardError'
    this.code = code
    this.status = init.status ?? (core ? ERROR_CODES[code] : 400)
    this.issues = init.issues
    Object.defineProperty(this, ERROR_BRAND, { value: true })
  }

  /** The JSON body for an error response. Never includes the cause. */
  toJSON(): ErrorBody {
    const body: ErrorBody = { code: this.code, message: this.message }
    return this.issues ? { ...body, issues: this.issues } : body
  }
}

/** True when the value is an {@link AuthwardError}. */
export function isAuthwardError(value: unknown): value is AuthwardError {
  return (
    value instanceof AuthwardError ||
    (typeof value === 'object' &&
      value !== null &&
      (value as Record<symbol, unknown>)[ERROR_BRAND] === true)
  )
}
