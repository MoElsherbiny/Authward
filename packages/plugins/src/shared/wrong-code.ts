import { type EndpointContext, emitEvent } from '@authward/core'

/**
 * Reports a wrong one-time code as `sign-in.failed`, so captcha, risk checks and the audit log
 * see guessed codes the way they see guessed passwords.
 * @param purpose what the code was for, such as `sign-in` or `reset-password`
 */
export async function reportWrongCode(
  ctx: EndpointContext,
  userId: string | null,
  method: string,
  purpose: string,
): Promise<void> {
  await emitEvent(ctx, { type: 'sign-in.failed', userId, detail: { method, purpose } })
}
