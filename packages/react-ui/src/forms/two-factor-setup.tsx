import { type SetupMethod, type TwoFactorSetupFlow, twoFactorSetupFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Field, Form, Messages, PasswordField, Stack } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link TwoFactorSetup}. */
export interface TwoFactorSetupProps {
  /** Whether two-step verification is already on for this user. */
  readonly enabled: boolean
  /**
   * Ask for the password first. Default: unless the server said the user has none.
   */
  readonly requirePassword?: boolean | undefined
  /** The method to turn on. Default: an authenticator app (`totp`). */
  readonly method?: SetupMethod | undefined
  /**
   * Draws the QR code for the `otpauth://` link with the library of your choice.
   * Without it, people type the setup key shown under the heading.
   */
  readonly renderQr?: ((uri: string) => ReactNode) | undefined
}

function BackupCodes(props: {
  readonly flow: TwoFactorSetupFlow
  readonly codes: readonly string[]
}): ReactNode {
  const { t } = useAuthUI()
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    const write = globalThis.navigator?.clipboard?.writeText(props.codes.join('\n'))
    void write?.then(() => setCopied(true)).catch(() => setCopied(false))
  }
  return (
    <Card title={t('titles.backupCodes')} subtitle={t('hints.backupCodes')} step="backup">
      <Stack>
        <ul className="ag-codes" aria-label={t('titles.backupCodes')}>
          {props.codes.map((value) => (
            <li key={value}>{value}</li>
          ))}
        </ul>
        <Button type="button" variant="secondary" onClick={copy}>
          {t(copied ? 'actions.copied' : 'actions.copy')}
        </Button>
        <Button type="button" onClick={() => props.flow.finish()}>
          {t('actions.done')}
        </Button>
      </Stack>
    </Card>
  )
}

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
export function TwoFactorSetup(props: TwoFactorSetupProps): ReactNode {
  const { client, t, cx, features } = useAuthUI()
  const { enabled } = props
  const requirePassword = props.requirePassword ?? features.hasPassword !== false
  const flow = useFlowInstance(
    () => twoFactorSetupFlow(client, { enabled, requirePassword }),
    enabled,
    requirePassword,
  )
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  const cancel = (
    <Button type="button" variant="secondary" onClick={() => flow.cancel()}>
      {t('actions.cancel')}
    </Button>
  )
  if (state.step === 'backup')
    return <BackupCodes flow={flow} codes={state.data?.backupCodes ?? []} />
  if (state.step === 'scan') {
    const uri = state.data?.totpURI
    const digits = state.data?.digits ?? 6
    return (
      <Card title={t('titles.scan')} subtitle={t('hints.scan', { digits })} step="scan">
        <Form onSubmit={() => void flow.confirm()}>
          <Messages error={state.error} notice={null} />
          {uri && props.renderQr ? props.renderQr(uri) : null}
          {state.data?.secret ? (
            <p className={cx('hint')}>
              {t('labels.manualKey')}: <span className="ag-secret">{state.data?.secret}</span>
            </p>
          ) : null}
          <Field
            label={t('labels.code')}
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            code
            maxLength={digits}
            autoFocus
            value={state.values.code}
            onChange={(value) => flow.setField('code', value)}
            error={state.fieldErrors.code}
          />
          <Button busy={busy}>{t('actions.verify')}</Button>
          {cancel}
        </Form>
      </Card>
    )
  }
  if (state.step === 'enable' || state.step === 'disable' || state.step === 'regenerate') {
    return (
      <Card
        title={t('titles.twoFactorSetup')}
        subtitle={t('hints.confirmPassword')}
        step={state.step}
      >
        <Form onSubmit={() => void flow.submitPassword()}>
          <Messages error={state.error} notice={null} />
          <PasswordField
            label={t('labels.password')}
            name="password"
            autoComplete="current-password"
            autoFocus
            value={state.values.password}
            onChange={(value) => flow.setField('password', value)}
            error={state.fieldErrors.password}
          />
          <Button busy={busy}>{t('actions.continue')}</Button>
          {cancel}
        </Form>
      </Card>
    )
  }
  const on = state.step === 'on'
  return (
    <Card title={t('titles.twoFactorSetup')} step={state.step}>
      <Stack>
        <Messages error={state.error} notice={state.notice} />
        <p className="ag-row">
          <span className={cx('label')}>{t('titles.twoFactorSetup')}</span>
          <span className="ag-badge">{t(on ? 'labels.twoFactorOn' : 'labels.twoFactorOff')}</span>
        </p>
        {on ? (
          <>
            <Button
              type="button"
              variant="secondary"
              busy={busy}
              onClick={() => flow.start('regenerate')}
            >
              {t('actions.regenerateCodes')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => flow.start('disable')}
            >
              {t('actions.disableTwoFactor')}
            </Button>
          </>
        ) : (
          <Button type="button" busy={busy} onClick={() => flow.start('enable', props.method)}>
            {t('actions.enableTwoFactor')}
          </Button>
        )}
      </Stack>
    </Card>
  )
}
