import type { AuthContext } from '@authward/core'
import { pluginError } from './errors'
import { HOUR, takeFromBudget } from './throttle'

/** Which numbers may get texts, and how many. `phoneNumber` sets it for every plugin. */
export interface SmsPolicy {
  /** Throws when codes may not go to this number. */
  readonly checkAllowed: (number: string) => Promise<void>
  /** Texts one number may get in an hour. */
  readonly perNumber: number
  /** Texts one signed-in or half signed-in user may cause in an hour. */
  readonly perUser: number
  /** Texts the whole app may send in an hour, or undefined for no limit. */
  readonly overall: number | undefined
}

/** Where the phone number plugin keeps its policy, so it survives a copied plugin object. */
const POLICY = Symbol.for('authward.sms-policy')

const DEFAULT_POLICY: SmsPolicy = {
  checkAllowed: async () => undefined,
  perNumber: 5,
  perUser: 10,
  overall: undefined,
}

/** Puts the policy on a plugin, where {@link takeSmsBudget} finds it. */
export function withSmsPolicy<P extends object>(plugin: P, policy: SmsPolicy): P {
  return Object.assign(plugin, { [POLICY]: policy })
}

function policyOf(context: AuthContext): SmsPolicy {
  for (const plugin of context.resolved.plugins) {
    const policy = (plugin as { [POLICY]?: SmsPolicy })[POLICY]
    if (policy) return policy
  }
  return DEFAULT_POLICY
}

/**
 * Checks and counts one text before it is sent, whichever plugin sends it. Texts cost money,
 * and an attacker can earn from the ones sent to their own numbers.
 * @param userId who asked for it, when known
 * @throws PHONE_NUMBER_NOT_ALLOWED, INVALID_PHONE_NUMBER or TOO_MANY_CODES
 */
export async function takeSmsBudget(
  context: AuthContext,
  number: string,
  userId: string | null,
): Promise<void> {
  const policy = policyOf(context)
  await policy.checkAllowed(number)
  const take = async (key: string, max: number): Promise<void> => {
    if (!(await takeFromBudget(context, key, max, HOUR))) throw pluginError('TOO_MANY_CODES')
  }
  if (userId) await take(`sms-user:${userId}`, policy.perUser)
  await take(`phone:${number}`, policy.perNumber)
  if (policy.overall !== undefined) await take('sms-overall', policy.overall)
}
