import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import type { EndpointContext } from '../http/endpoint'
import { hashToken } from '../session/token'

/** How long a proof is kept, in seconds. Checks can ask for a shorter window. */
const KEEP_FOR = 3600

type StepUpContext = Pick<EndpointContext, 'context'>
/** `step-up` is a second factor. `identity` is the password, which proves less. */
type Proof = 'step-up' | 'identity'

const where = (proof: Proof, sessionId: string) => [
  { field: 'identifier', value: `${proof}:${sessionId}` },
]

async function mark(ctx: StepUpContext, proof: Proof, sessionId: string): Promise<void> {
  const { context } = ctx
  const valueHash = await hashToken(bytesToBase64Url(randomBytes(32)))
  const expiresAt = new Date(context.now().getTime() + KEEP_FOR * 1000)
  await context.store.transaction(async (tx) => {
    await tx.deleteMany('verification', where(proof, sessionId))
    await tx.create('verification', {
      identifier: `${proof}:${sessionId}`,
      valueHash,
      expiresAt,
    })
  })
}

async function markedWithin(
  ctx: StepUpContext,
  proof: Proof,
  sessionId: string,
  seconds: number,
): Promise<boolean> {
  const { context } = ctx
  const [row] = await context.store.findMany<
    { createdAt: Date; expiresAt: Date } & Record<string, unknown>
  >('verification', {
    where: where(proof, sessionId),
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 1,
  })
  if (!row) return false
  const now = context.now().getTime()
  return row.expiresAt.getTime() > now && now - row.createdAt.getTime() <= seconds * 1000
}

/**
 * Records that the user of this session just confirmed it was them with a second factor,
 * such as a code or a passkey. {@link steppedUpWithin} reads it back.
 */
export function markSteppedUp(ctx: StepUpContext, sessionId: string): Promise<void> {
  return mark(ctx, 'step-up', sessionId)
}

/** Whether this session confirmed a second factor in the last `seconds`. */
export function steppedUpWithin(
  ctx: StepUpContext,
  sessionId: string,
  seconds: number,
): Promise<boolean> {
  return markedWithin(ctx, 'step-up', sessionId, seconds)
}

/** Records that the user of this session just gave their current password. */
export function markIdentityConfirmed(ctx: StepUpContext, sessionId: string): Promise<void> {
  return mark(ctx, 'identity', sessionId)
}

/**
 * Whether a session counts as fresh for a sensitive change: it started within
 * `session.freshAge`, or the user confirmed their password or a second factor since then.
 */
export async function isFreshSession(
  ctx: StepUpContext,
  session: { readonly id: string; readonly createdAt: Date },
): Promise<boolean> {
  const { freshAge } = ctx.context.resolved.session
  if (freshAge === 0) return false
  const age = (ctx.context.now().getTime() - session.createdAt.getTime()) / 1000
  if (age <= freshAge) return true
  if (await markedWithin(ctx, 'identity', session.id, freshAge)) return true
  return steppedUpWithin(ctx, session.id, freshAge)
}
