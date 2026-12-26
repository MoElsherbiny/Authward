import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import { takeFromBudget } from '../shared/throttle'
import { toBase32 } from './base32'
import { newBackupCodes } from './codes'
import { type AnyUser, twoFactorOn, verifiedPhone } from './delivery'
import { openPending, sealPending } from './pending-setup'
import { provenUser, reauthenticated } from './reauth'
import {
  type ConfirmBody,
  confirmBody,
  type EnableBody,
  enableBody,
  type PasswordBody,
  passwordBody,
} from './schemas'
import {
  claimTotpStep,
  findRow,
  newSecretBytes,
  openSecret,
  putRow,
  sealSecret,
  updateRow,
} from './service'
import { totpURI } from './totp'
import type { PreferredMethod, ResolvedTwoFactor } from './types'

/** What `enable` returns. Show the backup codes once; they are never shown again. */
export interface EnableResult {
  /** The link for a QR code, when an authenticator app is being set up. */
  readonly totpURI: string | null
  readonly backupCodes: string[]
}

const MAX_CONFIRM_TRIES = 5
const CONFIRM_WINDOW = 900

async function setEnabled(ctx: EndpointContext, userId: string, enabled: boolean): Promise<void> {
  await ctx.context.store.update('user', [{ field: 'id', value: userId }], {
    twoFactorEnabled: enabled,
  })
  await emitEvent(ctx, {
    type: enabled ? 'two-factor.enabled' : 'two-factor.disabled',
    userId,
  })
}

const uriFor = (
  settings: ResolvedTwoFactor,
  appName: string,
  email: string,
  secret: string,
): string =>
  totpURI({
    issuer: settings.issuer ?? appName,
    account: email,
    secret,
    settings: { digits: settings.digits, period: settings.period, window: 1 },
  })

/** Whether this method can be turned on: codes need a sender, and texts a verified number. */
function canSetUp(settings: ResolvedTwoFactor, user: AnyUser, method: PreferredMethod): boolean {
  if (method === 'email-otp') return settings.sendCode !== undefined
  if (method === 'sms') return settings.sendSms !== undefined && verifiedPhone(user) !== null
  return true
}

type Status = { status: boolean }
type Post<P extends string, B, R> = Endpoint<
  P,
  'POST',
  B extends undefined ? undefined : StandardSchemaV1<B>,
  undefined,
  R
>

/** The endpoints that turn two-factor on and off. */
export type TwoFactorSetupEndpoints = {
  readonly enableTwoFactor: Post<'/two-factor/enable', EnableBody, EnableResult>
  readonly confirmTwoFactor: Post<'/two-factor/confirm', ConfirmBody, Status>
  readonly disableTwoFactor: Post<'/two-factor/disable', PasswordBody, Status>
  readonly generateBackupCodes: Post<
    '/two-factor/generate-backup-codes',
    PasswordBody,
    { backupCodes: string[] }
  >
  readonly getTotpUri: Post<'/two-factor/get-totp-uri', PasswordBody, { totpURI: string }>
}

/** Builds the endpoints that turn two-factor on and off. */
export function setupEndpoints(settings: ResolvedTwoFactor): TwoFactorSetupEndpoints {
  /**
   * Starts two-step verification and returns the authenticator setup and backup codes. Needs the
   * password. For a user who already has two-step verification on, the current authenticator and
   * backup codes keep working until `confirm` accepts a code from the new one.
   */
  const enableTwoFactor: TwoFactorSetupEndpoints['enableTwoFactor'] = createEndpoint(
    '/two-factor/enable',
    { method: 'POST', stepUp: true, body: enableBody },
    async (ctx): Promise<EnableResult> => {
      const user = await provenUser(ctx, settings, ctx.body.password)
      const method = ctx.body.method ?? settings.method
      if (!canSetUp(settings, user, method)) throw new AuthwardError('FEATURE_DISABLED')
      const { codes, hashes } = await newBackupCodes(ctx.context, settings.backupCodeAmount)
      if (method !== 'totp') {
        await putRow(ctx.context, user.id, {
          secret: null,
          backupCodes: hashes,
          totpConfirmedAt: null,
          methods: [method],
        })
        await setEnabled(ctx, user.id, true)
        return { totpURI: null, backupCodes: codes }
      }
      const secret = toBase32(newSecretBytes())
      // Two-factor that is already on keeps working until the new app has shown a code.
      if (twoFactorOn(user) && (await findRow(ctx.context, user.id)))
        await updateRow(ctx.context, user.id, {
          pendingSetup: await sealPending(ctx.context, { secret, backupCodes: hashes }),
        })
      else
        await putRow(ctx.context, user.id, {
          secret: await sealSecret(ctx.context, secret),
          backupCodes: hashes,
          totpConfirmedAt: null,
          methods: ['totp'],
        })
      const appName = ctx.context.resolved.appName
      return { totpURI: uriFor(settings, appName, user.email, secret), backupCodes: codes }
    },
  )

  /** Confirms the authenticator app with a first code, which turns two-step verification on. */
  const confirmTwoFactor: TwoFactorSetupEndpoints['confirmTwoFactor'] = createEndpoint(
    '/two-factor/confirm',
    { method: 'POST', blockImpersonation: true, body: confirmBody },
    async (ctx): Promise<{ status: boolean }> => {
      const { user } = await requireSession(ctx)
      const row = await findRow(ctx.context, user.id)
      const pending = row ? await openPending(ctx.context, row) : null
      if (!row || (!pending && (!row.secret || row.totpConfirmedAt)))
        throw new AuthwardError('BAD_REQUEST', { message: 'Start setup first.' })
      const budget = `two-factor-confirm:${user.id}`
      if (!(await takeFromBudget(ctx.context, budget, MAX_CONFIRM_TRIES, CONFIRM_WINDOW)))
        throw new AuthwardError('TOO_MANY_REQUESTS')
      const secret = pending?.secret ?? (await openSecret(ctx.context, row))
      const input = { userId: user.id, secret, code: ctx.body.code }
      const step = await claimTotpStep(ctx.context, settings, input, null)
      if (step === null || !secret) throw pluginError('INVALID_TWO_FACTOR_CODE')
      await updateRow(ctx.context, user.id, {
        ...(pending
          ? { secret: await sealSecret(ctx.context, secret), backupCodes: pending.backupCodes }
          : {}),
        methods: ['totp'],
        totpConfirmedAt: ctx.context.now(),
        lastTotpStep: step,
        pendingSetup: null,
      })
      await setEnabled(ctx, user.id, true)
      return { status: true }
    },
  )

  /** Turns two-step verification off. Needs explicit re-authentication. */
  const disableTwoFactor: TwoFactorSetupEndpoints['disableTwoFactor'] = createEndpoint(
    '/two-factor/disable',
    { method: 'POST', stepUp: true, body: passwordBody },
    async (ctx): Promise<{ status: boolean }> => {
      const { user } = await reauthenticated(ctx, settings, ctx.body.password)
      await ctx.context.store.deleteMany('twoFactor', [{ field: 'userId', value: user.id }])
      await setEnabled(ctx, user.id, false)
      return { status: true }
    },
  )

  /** Makes new backup codes. The old ones stop working. */
  const generateBackupCodes: TwoFactorSetupEndpoints['generateBackupCodes'] = createEndpoint(
    '/two-factor/generate-backup-codes',
    { method: 'POST', stepUp: true, body: passwordBody },
    async (ctx): Promise<{ backupCodes: string[] }> => {
      const { user } = await reauthenticated(ctx, settings, ctx.body.password)
      if (!(await findRow(ctx.context, user.id))) throw pluginError('TWO_FACTOR_NOT_ENABLED')
      const { codes, hashes } = await newBackupCodes(ctx.context, settings.backupCodeAmount)
      await updateRow(ctx.context, user.id, { backupCodes: hashes })
      await emitEvent(ctx, { type: 'two-factor.backup-codes-replaced', userId: user.id })
      return { backupCodes: codes }
    },
  )

  /** Returns the authenticator app address while setup is still unconfirmed. */
  const getTotpUri: TwoFactorSetupEndpoints['getTotpUri'] = createEndpoint(
    '/two-factor/get-totp-uri',
    { method: 'POST', stepUp: true, body: passwordBody },
    async (ctx): Promise<{ totpURI: string }> => {
      const user = await provenUser(ctx, settings, ctx.body.password)
      const row = await findRow(ctx.context, user.id)
      const pending = row ? await openPending(ctx.context, row) : null
      const first = row && row.totpConfirmedAt === null ? await openSecret(ctx.context, row) : null
      const secret = pending?.secret ?? first
      if (!secret) throw new AuthwardError('NOT_FOUND')
      return { totpURI: uriFor(settings, ctx.context.resolved.appName, user.email, secret) }
    },
  )

  return { enableTwoFactor, confirmTwoFactor, disableTwoFactor, generateBackupCodes, getTotpUri }
}
