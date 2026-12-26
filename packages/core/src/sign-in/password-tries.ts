import { keyedHash } from '../crypto/sealed'
import type { EndpointContext } from '../http/endpoint'
import { rateLimitKey } from '../rate-limit/ip-key'
import { clientIpOf } from '../session/client-ip'
import { knownDevice } from './known-device'
import { claimSignInAttempt, clearFailedSignIns } from './lockout'

/** How many networks must use up their tries before an identifier is locked for every one. */
const NETWORKS = 5

/** One count a password try goes to. */
interface TryCount {
  readonly source?: string
  /** Multiplies `lockout.maxFailures`. */
  readonly times?: number
}

/**
 * Where a try from this request counts. A device that signed in before has a count of its own.
 * Any other try counts for its network first, so one client can only lock itself out, and then
 * for the identifier, so many networks together still run into a limit. When the address is
 * unknown there is only the identifier.
 */
async function countsFor(ctx: EndpointContext, identifier: string): Promise<readonly TryCount[]> {
  const device = await knownDevice(ctx, identifier)
  if (device) return [{ source: device }]
  const ip = clientIpOf(ctx)
  if (ip === null) return [{}]
  const network = await keyedHash(ctx.context, 'lockout-network', rateLimitKey(ip))
  return [{ source: `net-${network}` }, { times: NETWORKS }]
}

/** The tries of one password sign-in, counted before the password is checked. */
export interface PasswordTry {
  /** Clears the counts once the password was right. */
  readonly clear: () => Promise<void>
}

/**
 * Counts one password try for an identifier.
 * @throws AuthwardError TOO_MANY_REQUESTS while its device, network or identifier is locked
 */
export async function claimPasswordTry(
  ctx: EndpointContext,
  identifier: string,
): Promise<PasswordTry> {
  const { context } = ctx
  if (!context.resolved.emailAndPassword.lockout) return { clear: async () => {} }
  const counts = await countsFor(ctx, identifier)
  // In order: a try refused for its network must not count towards everyone's limit.
  for (const { source, times } of counts)
    await claimSignInAttempt(context, identifier, source, times)
  return {
    clear: async () => {
      await Promise.all(counts.map(({ source }) => clearFailedSignIns(context, identifier, source)))
    },
  }
}
