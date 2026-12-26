import { type Env, error, type Finding, ok, type RawOptions, warn } from './types'

/** 32 random bytes, base64url encoded, as `npx @authward/cli secret` prints. */
const STRONG_LENGTH = 43

function fromEnv(value: string, env: Env): boolean {
  return Object.values(env).includes(value)
}

function strength(secret: string): Finding {
  if (secret.length < STRONG_LENGTH)
    return warn(
      `The secret has ${secret.length} characters. Use 32 random bytes (43 characters): run \`npx @authward/cli secret\`.`,
    )
  return ok('The secret is long enough.')
}

function retired(options: RawOptions, env: Env, secret: string): Finding[] {
  const previous =
    options.previousSecrets ??
    (env.AUTH_PREVIOUS_SECRETS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
  if (previous.length === 0) return []
  if (previous.includes(secret))
    return [warn('`previousSecrets` lists the current secret. Keep only retired secrets there.')]
  return [
    warn(
      'A retired secret is still trusted. Run `npx @authward/cli reseal`, then remove it once the report is clear. If it leaked, remove it now.',
    ),
  ]
}

/**
 * Checks where the secret comes from and how strong it is. A secret written into the auth
 * file ends up in git, where anyone who can read the code can forge sessions.
 */
export function secretChecks(options: RawOptions, env: Env): Finding[] {
  const written = typeof options.secret === 'string' ? options.secret : undefined
  const secret = written ?? env.AUTH_SECRET
  if (!secret)
    return [
      warn(
        'No secret is set here. Set AUTH_SECRET where the app runs. `npx @authward/cli secret` makes one.',
      ),
    ]
  const findings = [strength(secret), ...retired(options, env, secret)]
  if (written && !fromEnv(written, env))
    findings.unshift(
      error(
        'The secret is written in your auth file, so it ends up in git. Read it from AUTH_SECRET instead.',
      ),
    )
  return findings
}
