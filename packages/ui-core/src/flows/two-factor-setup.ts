import { post, sessionChanged, type UiClient } from '../client'
import { baseOf, createEngine, type Outcome } from '../flow'
import type { FlowBase } from '../types'
import { cleanCode, code, required } from '../validate'

/** The fields of the two-factor setup flow. */
export type TwoFactorSetupField = 'password' | 'code'

/**
 * `off` or `on`, `enable`, `disable` or `regenerate` while asking for the password,
 * `scan` while the authenticator app is added, and `backup` while new codes are shown.
 */
export type TwoFactorSetupStep =
  'off' | 'enable' | 'scan' | 'backup' | 'on' | 'disable' | 'regenerate'

/** What the setup steps hold. It lives only in memory and is cleared on `finish`. */
export interface TwoFactorSetupData {
  readonly totpURI?: string | null
  /** The key to type in by hand when the QR code can't be scanned. */
  readonly secret?: string | null
  readonly backupCodes?: readonly string[]
  /** How many digits the app's codes have, 6 or 8. */
  readonly digits?: number
}

/** The two-factor methods a user can turn on from settings. */
export type SetupMethod = 'totp' | 'email-otp' | 'sms'

/** Turns two-step verification on and off, and makes new backup codes. */
export interface TwoFactorSetupFlow
  extends FlowBase<TwoFactorSetupField, TwoFactorSetupStep, TwoFactorSetupData> {
  /** Starts turning it on, disabling it or making new codes. */
  readonly start: (intent: 'enable' | 'disable' | 'regenerate', method?: SetupMethod) => void
  /** Sends the password for the step that asked for it. */
  readonly submitPassword: () => Promise<boolean>
  /** Confirms the authenticator app with its first code. */
  readonly confirm: () => Promise<boolean>
  /** Leaves the backup codes screen and forgets the codes. */
  readonly finish: () => void
  /** Goes back to `on` or `off` without changing anything. */
  readonly cancel: () => void
}

const OTPAUTH = /^otpauth:\/\/totp\/[^\s]{1,1024}$/

/** Reads the secret out of an `otpauth://` link, so it can be typed in by hand. */
export function totpSecret(uri: string | null | undefined): string | null {
  if (!uri || !OTPAUTH.test(uri)) return null
  const secret = new URL(uri).searchParams.get('secret')
  return secret && /^[A-Z2-7]{16,128}=*$/i.test(secret) ? secret : null
}

/** How many digits the app will show, from the `otpauth://` link. 6 unless it says 8. */
export function totpDigits(uri: string | null | undefined): number {
  if (!uri || !OTPAUTH.test(uri)) return 6
  return new URL(uri).searchParams.get('digits') === '8' ? 8 : 6
}

/** Settings for {@link twoFactorSetupFlow}. */
export interface TwoFactorSetupOptions {
  /** Whether it is already on for this user. */
  readonly enabled: boolean
  /**
   * Ask for the password first. Default `true`. Set `false` for users without one: a recent
   * sign-in is enough to turn it on, and the server asks for a code before anything else.
   */
  readonly requirePassword?: boolean | undefined
}

/** Creates the two-factor setup flow. */
export function twoFactorSetupFlow(
  client: UiClient,
  options: TwoFactorSetupOptions,
): TwoFactorSetupFlow {
  const engine = createEngine<TwoFactorSetupField, TwoFactorSetupStep, TwoFactorSetupData>(
    options.enabled ? 'on' : 'off',
    { password: '', code: '' },
  )
  let method: SetupMethod = 'totp'
  let untold = false
  let resting: 'on' | 'off' = options.enabled ? 'on' : 'off'

  const start: TwoFactorSetupFlow['start'] = (intent, chosen = 'totp') => {
    method = chosen
    if (options.requirePassword === false) void submitIntent(intent, {})
    else engine.goTo(intent, null)
  }

  type Step = Outcome<TwoFactorSetupField, TwoFactorSetupStep, TwoFactorSetupData>
  const clear = ['password'] as const

  type Proof = { readonly password?: string }

  const disable = async (proof: Proof): Promise<Step> => {
    const result = await post(client, '/two-factor/disable', proof)
    if (result.error) return { error: result.error }
    resting = 'off'
    await sessionChanged(client)
    return { step: 'off', notice: 'notices.twoFactorOff', clear, data: null }
  }

  const regenerate = async (proof: Proof): Promise<Step> => {
    const path = '/two-factor/generate-backup-codes'
    const result = await post<{ backupCodes?: string[] }>(client, path, proof)
    if (result.error) return { error: result.error }
    return { step: 'backup', clear, data: { backupCodes: result.data?.backupCodes ?? [] } }
  }

  /**
   * Shows the backup codes. The session store hears about it only once they are saved: an app
   * that redraws on every session change would otherwise take them off the screen for good.
   */
  const turnedOn = (backupCodes: readonly string[]): Step => {
    resting = 'on'
    untold = true
    return { step: 'backup', clear: ['password', 'code'], data: { backupCodes } }
  }

  const enable = async (proof: Proof): Promise<Step> => {
    const result = await post<{ totpURI?: string | null; backupCodes?: string[] }>(
      client,
      '/two-factor/enable',
      { ...proof, method },
    )
    if (result.error) return { error: result.error }
    const uri = result.data?.totpURI
    const totpURI = uri && OTPAUTH.test(uri) ? uri : null
    const backupCodes = result.data?.backupCodes ?? []
    const digits = totpDigits(totpURI)
    const data = { totpURI, secret: totpSecret(totpURI), backupCodes, digits }
    if (totpURI) return { step: 'scan', clear, data }
    return turnedOn(data.backupCodes)
  }

  const act = (intent: TwoFactorSetupStep, proof: Proof): Promise<Step> => {
    if (intent === 'disable') return disable(proof)
    return intent === 'regenerate' ? regenerate(proof) : enable(proof)
  }
  const submitIntent = (intent: TwoFactorSetupStep, proof: Proof): Promise<boolean> =>
    engine.run({}, () => act(intent, proof))
  const submitPassword = (): Promise<boolean> =>
    engine.run({ rules: { password: [required] }, clearOnError: ['password'] }, () => {
      const { step, values } = engine.get()
      return act(step, { password: values.password })
    })

  const confirm = (): Promise<boolean> =>
    engine.run({ rules: { code: [code] }, clearOnError: ['code'] }, async () => {
      const result = await post(client, '/two-factor/confirm', {
        code: cleanCode(engine.get().values.code),
      })
      if (result.error) return { error: result.error }
      return turnedOn(engine.get().data?.backupCodes ?? [])
    })

  return {
    ...baseOf(engine),
    start,
    submitPassword,
    confirm,
    finish: () => {
      engine.goTo(resting, null)
      // Only now: a page that shows something else once the factor is on would take the backup
      // codes, which are shown once, off the screen.
      if (!untold) return
      untold = false
      void sessionChanged(client)
    },
    cancel: () => {
      engine.setField('password', '')
      engine.setField('code', '')
      engine.goTo(resting, null)
    },
  }
}
