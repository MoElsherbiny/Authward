import { type FlowOptions, post, type UiClient } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import type { SignInWithPasskey } from '../passkey'
import type { FlowBase } from '../types'
import { cleanCode, code } from '../validate'

/** The ways a step-up code can be sent. An authenticator app and backup codes need no sending. */
export type StepUpChannel = 'email-otp' | 'sms'

/** Settings for {@link stepUpFlow}. */
export interface StepUpOptions extends FlowOptions {
  /** Runs the passkey prompt. Without it, a passkey can't confirm the change. */
  readonly passkey?: SignInWithPasskey | undefined
}

/** Confirms a signed-in person with their second factor before a sensitive change. */
export interface StepUpFlow extends FlowBase<'code', 'code' | 'done'> {
  /** Checks the code. The server tells an app code, a sent code and a backup code apart. */
  readonly submit: () => Promise<boolean>
  readonly sendCode: (channel: StepUpChannel) => Promise<boolean>
  readonly passkey: () => Promise<boolean>
}

/** Creates the step-up flow. On `done`, call the gate's `confirmed`. */
export function stepUpFlow(client: UiClient, options: StepUpOptions = {}): StepUpFlow {
  const engine = createEngine<'code', 'code' | 'done'>('code', { code: '' })
  const cooldown = createCooldown(30, options.now)
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { code: [code] }, clearOnError: ['code'] }, async () => {
      const body = { code: cleanCode(engine.get().values.code) }
      const result = await post(client, '/two-factor/step-up', body)
      return result.error ? { error: result.error } : { step: 'done', clear: ['code'] }
    })
  const sendCode = (method: StepUpChannel): Promise<boolean> =>
    engine.run({}, async () => {
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const result = await post(client, '/two-factor/step-up/send-code', { method })
      if (result.error) return { error: result.error }
      cooldown.start()
      engine.countDown(cooldown.secondsLeft)
      return { status: 'idle', notice: 'notices.codeSent' }
    })
  const passkey = (): Promise<boolean> =>
    engine.run({}, async () => {
      const result = await options.passkey?.({ use: 'step-up' })
      if (!result) return { status: 'idle' }
      return result.error ? { error: result.error } : { step: 'done' }
    })
  return { ...baseOf(engine), submit, sendCode, passkey }
}
