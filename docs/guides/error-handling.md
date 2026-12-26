# Error handling

Every error Authward produces has a stable machine-readable `code`, an HTTP `status`, and a safe
`message` that never leaks secrets, stack traces or whether an account exists. Decide how your app
reacts by checking `code`, never by matching `message` text.

## On the server (`auth.api`)

Server calls through `auth.api` return data directly and throw `AuthwardError` when a request
fails. Use `isAuthwardError(error)` from `@authward/core` rather than `instanceof` when your code
can cross module boundaries or realms — it checks the cross-realm `Symbol.for('authward.error')`
brand.

```ts
import { AuthwardError, isAuthwardError } from '@authward/core'

try {
  await auth.api.signInEmail({
    body: { email, password },
    headers: request.headers,
    rateLimit: true,
  })
} catch (error) {
  if (!isAuthwardError(error)) throw error

  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return Response.json({ error: 'Wrong email or password.' }, { status: 401 })
    case 'EMAIL_NOT_VERIFIED':
      return Response.json({ error: 'Verify your email before signing in.' }, { status: 403 })
    case 'TOO_MANY_REQUESTS':
      return Response.json({ error: 'Too many attempts. Try again shortly.' }, { status: 429 })
    default:
      return Response.json(error.toJSON(), { status: error.status })
  }
}
```

When writing custom hooks or plugin endpoints, throw `AuthwardError` with a stable code:

```ts
import { AuthwardError } from '@authward/core'

if (!allowed) {
  throw new AuthwardError('FORBIDDEN', {
    message: 'Sign-ups are closed for this workspace.',
  })
}
```

Any unexpected error thrown inside a handler is logged internally and converted to
`500 INTERNAL_ERROR`. Its `cause` and stack trace are never sent to clients.

## In the browser (`@authward/client`)

Client methods never throw for HTTP errors. Every call resolves to `{ data, error }`:

```ts
import type { ClientError } from '@authward/client'

const { data, error } = await authClient.signIn.email({ email, password })

if (error) {
  handleAuthError(error)
} else if ('challenge' in data) {
  openSecondFactorStep(data)
} else {
  location.assign('/dashboard')
}

function handleAuthError(error: ClientError) {
  if (error.code === 'NETWORK_ERROR') {
    showMessage('Cannot reach the server. Check your connection and try again.')
    return
  }
  if (error.code === 'ABORTED') return
  showMessage(error.message)
}
```

Every `ClientError` has:

| Field        | Type                                        | Meaning                                                           |
| ------------ | ------------------------------------------- | ----------------------------------------------------------------- |
| `code`       | `string`                                    | Stable error code such as `INVALID_EMAIL_OR_PASSWORD`             |
| `status`     | `number`                                    | HTTP status code, or `0` for network / abort errors               |
| `message`    | `string`                                    | Safe default message                                              |
| `issues`     | `readonly { path, message }[] \| undefined` | Field-level validation problems for `400 VALIDATION_ERROR`        |
| `retryAfter` | `number \| undefined`                       | Wait time in seconds parsed from `Retry-After` on `429` responses |

Special client-side codes when the server did not return a normal Authward error body:

- **`NETWORK_ERROR` (status `0`):** offline, DNS error, CORS block, or connection dropped mid-read.
- **`ABORTED` (status `0`):** you cancelled the call with an `AbortSignal`.
- **`UNKNOWN_ERROR`:** an error status from a proxy or server that was not in Authward's JSON shape.
- **`INVALID_RESPONSE`:** a 2xx response whose body was not valid JSON.

## Field validation (`VALIDATION_ERROR`)

When a request body or query fails schema validation, Authward answers `400 VALIDATION_ERROR` with
an `issues` array. Map `issue.path` to per-field messages in your form:

```ts
const { error } = await authClient.signUp.email({ name, email, password })

if (error?.code === 'VALIDATION_ERROR' && error.issues) {
  const fieldErrors: Record<string, string> = {}
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form')
    fieldErrors[field] ??= issue.message
  }
  showFieldErrors(fieldErrors)
}
```

## Rate limits and lockouts (`429 TOO_MANY_REQUESTS`)

Rate limits and account lockout both answer `429 TOO_MANY_REQUESTS` with a `Retry-After` header.
The typed client parses that header into `error.retryAfter` (seconds):

```ts
const { error } = await authClient.signIn.email({ email, password })

if (error?.code === 'TOO_MANY_REQUESTS') {
  const seconds = error.retryAfter ?? 60
  showMessage(`Too many attempts. Wait ${seconds} seconds before trying again.`)
  disableSubmitFor(seconds)
}
```

When a user is locked out of password sign-in, offer a link to password reset: completing a
password reset clears the lockout for that account.

## OAuth and email link `?error=` callbacks

Flows that redirect the browser back to your app — social sign-in, enterprise SSO, SAML, and email
verification links — pass the failure code in lower case as `?error=<code_in_lower_case>` on
`errorCallbackURL` (or `callbackURL`, or Authward's built-in `/error` page).

Common callback codes:

| Query value             | Cause                                                                   |
| ----------------------- | ----------------------------------------------------------------------- |
| `access_denied`         | The user cancelled sign-in at the provider                              |
| `state_mismatch`        | Expired (>10 min), replayed, or missing OAuth state cookie              |
| `account_not_linked`    | An account already exists with that email and the provider is untrusted |
| `invalid_token`         | Expired, already used, or malformed email verification link             |
| `email_not_found`       | The provider did not share an email address for a new user              |
| `token_exchange_failed` | The provider refused the code exchange (check client secret & URI)      |

**Never render `searchParams.get('error')` directly in your UI.** Always look it up in a fixed map
(or use `errorFromQuery` from `@authward/ui-core`) and fall back to a generic message so an
attacker cannot craft a misleading notice in a link:

```ts
const OAUTH_ERRORS: Readonly<Record<string, string>> = {
  access_denied: 'Sign-in was cancelled.',
  state_mismatch: 'Your sign-in session expired. Please try again.',
  account_not_linked:
    'An account with that email already exists. Sign in with your original method, then link this provider in account settings.',
  invalid_token: 'That link has expired or was already used. Request a new one.',
  email_not_found: 'This provider did not share an email address.',
}

export function readCallbackError(search: string): string | null {
  const raw = new URLSearchParams(search).get('error')
  if (!raw) return null
  return OAUTH_ERRORS[raw.toLowerCase()] ?? 'Sign-in could not be completed. Please try again.'
}
```

## Mapping error codes to UI copy

Keep one table that translates Authward codes into your app's tone or language, and preserve
Authward's anti-enumeration rules (never tell users "no account exists for this email"):

```ts
const MESSAGES: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: 'Check your email and password and try again.',
  EMAIL_NOT_VERIFIED: 'Please verify your email address before signing in.',
  PASSWORD_TOO_WEAK: 'Choose a stronger password that is not easy to guess.',
  PASSWORD_LEAKED: 'That password appeared in a public data breach. Choose a different one.',
  PASSWORD_REUSED: 'You used that password recently. Choose a new one.',
  SESSION_NOT_FRESH: 'Confirm your password or sign in again to continue.',
  STEP_UP_REQUIRED: 'Enter a fresh two-factor code to confirm this action.',
  TOO_MANY_REQUESTS: 'Too many attempts. Wait a moment and try again.',
}

export function formatAuthError(code: string): string {
  return MESSAGES[code] ?? 'Something went wrong. Please try again.'
}
```

If you use the [prebuilt screens](../api/ui.md), `@authward/ui-core` already translates every error
code into six languages (`en`, `ar`, `de`, `es`, `fr`, `pt`) and lets you override any wording with
`defineUiLocale`.

## Related pages

- [Error codes reference](../reference/errors.md): every error code, status and fix
- [Error code index](../reference/error-index.md): quick lookup by package
- [Typed client](../api/client.md): `{ data, error }`, network errors and `useSession`
- [Troubleshooting](../TROUBLESHOOTING.md): resolving common runtime errors
