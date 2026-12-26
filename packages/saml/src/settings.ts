import { AuthwardError } from '@authward/core'
import { type ResolvedSso, resolveSso } from '@authward/plugins'
import { checkSigningKeys } from './signing-keys'
import type { SamlOptions, SamlSigningKey } from './types'

/** {@link SamlOptions} with defaults filled in. */
export interface ResolvedSaml extends ResolvedSso {
  readonly clockSkewMs: number
  readonly maxAssertionAgeMs: number
  readonly signingKeys: readonly SamlSigningKey[]
}

function seconds(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
) {
  const chosen = value ?? fallback
  if (!Number.isInteger(chosen) || chosen < min || chosen > max)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `saml: ${name} must be a whole number of seconds from ${min} to ${max}.`,
    })
  return chosen * 1000
}

/** Checks the options and fills in defaults. Role rules are the same as the `sso` plugin's. */
export function resolveSaml(options: SamlOptions = {}): ResolvedSaml {
  const roles = resolveSso({
    ...(options.defaultRole === undefined ? {} : { defaultRole: options.defaultRole }),
    ...(options.assignableRoles === undefined ? {} : { assignableRoles: options.assignableRoles }),
    ...(options.disableSignUp === undefined ? {} : { disableSignUp: options.disableSignUp }),
    ...(options.maximumConnections === undefined
      ? {}
      : { maximumConnections: options.maximumConnections }),
    ...(options.membershipLimit === undefined ? {} : { membershipLimit: options.membershipLimit }),
  })
  return {
    ...roles,
    clockSkewMs: seconds(options.clockSkew, 60, 0, 300, 'clockSkew'),
    maxAssertionAgeMs: seconds(options.maxAssertionAge, 600, 60, 3600, 'maxAssertionAge'),
    signingKeys: checkSigningKeys(options.signingKeys ?? []),
  }
}
