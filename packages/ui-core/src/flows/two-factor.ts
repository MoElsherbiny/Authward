import { afterSignIn, type TwoFactorData } from '../after-sign-in'
import { type FlowOptions, post, type UiClient } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import type { SignInWithPasskey } from '../passkey'
import type { FlowBase } from '../types'
import { cleanCode, code } from '../validate'

/** The field of the two-factor step. */
export type TwoFactorField = 'code'
/** `two-factor`, then `done`. */
export type TwoFactorStep = 'two-factor' | 'done'

/** The second step of a sign-in, whatever the first one was. */
export interface TwoFactorFlow extends FlowBase<TwoFactorField, TwoFactorStep, TwoFactorData> {
  /** Sends the code. `trustDevice` skips the step on this device next time. */
  readonly submit: (trustDevice?: boolean) => Promise<boolean>
  /** Switches to another method the challenge allows, such as a backup code. */
  readonly switchMethod: (method: string) => boolean
  /** Sends a code by email or text, for those methods. Waits between sends. */
  readonly sendCode: () => Promise<boolean>
  /** Passes the step with a passkey. */
  readonly passkey: () => Promise<boolean>
}

/** Settings for {@link twoFactorFlow}. */
export interface TwoFactorOptions extends FlowOptions {
  /** The step to finish: a sign-in flow's `data`, or a hosted page's `route.challenge`. */
  readonly challenge: TwoFactorData
  /** Runs the passkey prompt. Without it, a passkey isn't offered. */
  readonly passkey?: SignInWithPasskey | undefined
}

const SEND_PATHS: Readonly<Record<string, string>> = {
  'email-otp': '/two-factor/send-otp',
  sms: '/two-factor/send-sms',
}

const sendsCode = (method: string): boolean => method in SEND_PATHS

/** What a two-factor view shows, worked out once for every kit. */
export interface TwoFactorView {
  readonly method: string
  /** The other methods to offer. A passkey only where the app can open its prompt. */
  readonly others: readonly string[]
  /** `true` when there is no code to type: the button opens the passkey prompt. */
  readonly passkeyOnly: boolean
  readonly sends: boolean
  /** Days to put in "Trust this device", or 0 to leave the choice out. */
  readonly trustDays: number
}

/** Works out {@link TwoFactorView} from the flow's data and what the server has on. */
export function twoFactorView(
  data: TwoFactorData,
  context: {
    readonly canUsePasskey: boolean
    readonly trustDeviceDays: number
    readonly offerTrustDevice?: boolean | undefined
  },
): TwoFactorView {
  const { method, methods } = data
  const passkeyOnly = method === 'passkey'
  const offer = context.offerTrustDevice ?? context.trustDeviceDays > 0
  return {
    method,
    others: methods.filter(
      (item) => item !== method && (item !== 'passkey' || context.canUsePasskey),
    ),
    passkeyOnly,
    sends: sendsCode(method),
    trustDays: offer && !passkeyOnly ? context.trustDeviceDays || 30 : 0,
  }
}

/** Creates the two-factor step. The server keeps the pending sign-in; this only answers it. */
export function twoFactorFlow(client: UiClient, options: TwoFactorOptions): TwoFactorFlow {
  const engine = createEngine<TwoFactorField, TwoFactorStep, TwoFactorData>(
    'two-factor',
    { code: '' },
    options.challenge,
  )
  const cooldown = createCooldown(30, options.now)
  const current = (): TwoFactorData => engine.get().data ?? options.challenge

  const submit = (trustDevice = false): Promise<boolean> =>
    engine.run({ rules: { code: [code] }, clearOnError: ['code'] }, async () => {
      const body = {
        code: cleanCode(engine.get().values.code),
        method: current().method,
        trustDevice,
      }
      return afterSignIn(client, await post(client, '/two-factor/verify', body), ['code'])
    })

  const sendCode = (): Promise<boolean> =>
    engine.run({}, async () => {
      const path = SEND_PATHS[current().method]
      if (!path) return { status: 'idle' }
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const result = await post(client, path)
      if (result.error) return { error: result.error }
      cooldown.start()
      engine.countDown(cooldown.secondsLeft)
      return { status: 'idle', notice: 'notices.codeSent' }
    })

  const passkey = (): Promise<boolean> =>
    engine.run({}, async () => {
      const result = await options.passkey?.({ use: 'two-factor' })
      return result ? afterSignIn(client, result, ['code']) : { status: 'idle' }
    })

  return {
    ...baseOf(engine),
    submit,
    sendCode,
    passkey,
    switchMethod(method) {
      if (!current().methods.includes(method)) return false
      engine.goTo('two-factor', { ...current(), method })
      engine.setField('code', '')
      return true
    },
  }
}
