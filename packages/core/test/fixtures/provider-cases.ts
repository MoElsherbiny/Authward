import type { ProviderCase } from './provider-case'
import { CASES_A } from './provider-cases-first'
import { CASES_B } from './provider-cases-second'

export type { ProviderCase }

const TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

/** Every built-in provider. */
export const PROVIDER_CASES: readonly ProviderCase[] = [...CASES_A, ...CASES_B]

/** Claims some providers need in every ID token, such as Microsoft's tenant id. A mock without the `email` scope sends no email. */
export const EXTRA_CLAIMS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  microsoft: { tid: TENANT, xms_edov: true },
  roblox: { email: undefined, email_verified: undefined },
}
