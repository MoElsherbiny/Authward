import { afterSignIn, type TwoFactorData } from '../after-sign-in'
import { type FlowOptions, post, type UiClient } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import type { UiMessageKey } from '../strings'
import type { FlowBase } from '../types'
import { cleanCode, cleanPhone, code, email, phone, type Rule } from '../validate'

/** The fields of a one-time code sign-in: where the code goes, and the code. */
export type OneTimeCodeField = 'address' | 'code'
/** `address`, then `code`, then `two-factor` when the account has it on, then `done`. */
export type OneTimeCodeStep = 'address' | 'code' | 'two-factor' | 'done'

/** Sign in with a one-time code sent by email or text message. */
export interface OneTimeCodeFlow
  extends FlowBase<OneTimeCodeField, OneTimeCodeStep, TwoFactorData> {
  /** Sends a code. On the `code` step it sends a new one, after the wait. */
  readonly sendCode: () => Promise<boolean>
  /** Signs in with the code. */
  readonly verify: () => Promise<boolean>
  /** Back to the first step, to fix a typo. */
  readonly changeAddress: () => void
}

/** Settings for the one-time code flows. */
export interface OneTimeCodeOptions extends FlowOptions {
  /** The email or phone number to start with. */
  readonly address?: string | null | undefined
  /** Seconds between sends. Default 60. */
  readonly cooldown?: number | undefined
}

/** How the two one-time code screens differ, as message keys and field settings. */
export interface OneTimeCodeWording {
  readonly title: UiMessageKey
  readonly hint: UiMessageKey
  readonly label: UiMessageKey
  readonly change: UiMessageKey
  /** The input's `type`, `autocomplete` and `inputmode`. */
  readonly type: 'email' | 'tel'
  readonly name: string
}

/** The wording of the email and phone code screens. */
export const oneTimeCodeWording: {
  readonly email: OneTimeCodeWording
  readonly phone: OneTimeCodeWording
} = {
  email: {
    title: 'titles.emailOtp',
    hint: 'hints.email-otp',
    label: 'labels.email',
    change: 'actions.otherEmail',
    type: 'email',
    name: 'email',
  },
  phone: {
    title: 'titles.phoneOtp',
    hint: 'hints.phoneOtp',
    label: 'labels.phone',
    change: 'actions.changePhone',
    type: 'tel',
    name: 'phone',
  },
}

interface Channel {
  readonly rule: Rule
  readonly clean: (address: string) => string
  readonly sendPath: string
  readonly sendBody: (address: string) => object
  readonly verifyPath: string
  readonly verifyBody: (address: string, code: string) => object
}

const EMAIL: Channel = {
  rule: email,
  clean: (address) => address.trim(),
  sendPath: '/email-otp/send-verification-otp',
  sendBody: (address) => ({ email: address, type: 'sign-in' }),
  verifyPath: '/sign-in/email-otp',
  verifyBody: (address, otp) => ({ email: address, otp }),
}

const PHONE: Channel = {
  rule: phone,
  clean: cleanPhone,
  sendPath: '/phone-number/send-otp',
  sendBody: (phoneNumber) => ({ phoneNumber }),
  verifyPath: '/phone-number/verify',
  verifyBody: (phoneNumber, otp) => ({ phoneNumber, code: otp }),
}

function oneTimeCodeFlow(
  client: UiClient,
  channel: Channel,
  options: OneTimeCodeOptions,
): OneTimeCodeFlow {
  const engine = createEngine<OneTimeCodeField, OneTimeCodeStep, TwoFactorData>('address', {
    address: options.address ?? '',
    code: '',
  })
  const cooldown = createCooldown(options.cooldown ?? 60, options.now)
  const address = (): string => channel.clean(engine.get().values.address)

  const sendCode = (): Promise<boolean> =>
    engine.run({ rules: { address: [channel.rule] } }, async () => {
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const result = await post(client, channel.sendPath, channel.sendBody(address()))
      if (result.error) return { error: result.error }
      cooldown.start()
      engine.countDown(cooldown.secondsLeft)
      return { step: 'code', status: 'idle', notice: 'notices.codeSent', clear: ['code'] }
    })

  const verify = (): Promise<boolean> =>
    engine.run({ rules: { code: [code] }, clearOnError: ['code'] }, async () => {
      const body = channel.verifyBody(address(), cleanCode(engine.get().values.code))
      return afterSignIn(client, await post(client, channel.verifyPath, body), ['code'])
    })

  return {
    ...baseOf(engine),
    sendCode,
    verify,
    changeAddress() {
      engine.goTo('address', null)
      engine.setField('code', '')
    },
  }
}

/** Sign in with a code sent by email. Needs the `emailOTP` plugin. */
export function emailOtpFlow(client: UiClient, options: OneTimeCodeOptions = {}): OneTimeCodeFlow {
  return oneTimeCodeFlow(client, EMAIL, options)
}

/** Sign in with a code sent by text message. Needs the `phoneNumber` plugin. */
export function phoneOtpFlow(client: UiClient, options: OneTimeCodeOptions = {}): OneTimeCodeFlow {
  return oneTimeCodeFlow(client, PHONE, options)
}
