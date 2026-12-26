import { type SetupMethod, type TwoFactorSetupFlow, twoFactorSetupFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useAuthUI } from '../context'
import { CopyButton } from '../org-parts'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link TwoFactorSetup}. */
export interface TwoFactorSetupProps {
  /** Whether two-step verification is already on for this user. */
  readonly enabled: boolean
  /** Ask for the password first. Default: unless the server said the user has none. */
  readonly requirePassword?: boolean | undefined
  /** The method to turn on. Default: an authenticator app (`totp`). */
  readonly method?: SetupMethod | undefined
  /**
   * Draws the QR code for the `otpauth://` link, such as with `react-native-qrcode-svg`.
   * Without it, people type the setup key shown under the heading.
   */
  readonly renderQr?: ((uri: string) => ReactNode) | undefined
}

function BackupCodes(props: {
  readonly flow: TwoFactorSetupFlow
  readonly codes: readonly string[]
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return (
    <Card title={t('titles.backupCodes')} subtitle={t('hints.backupCodes')} step="backup">
      <View style={s.form}>
        <View role="list" aria-label={t('titles.backupCodes')} style={s.field}>
          {props.codes.map((value) => (
            <Text key={value} role="listitem" selectable style={s.secret}>
              {value}
            </Text>
          ))}
        </View>
        <CopyButton text={props.codes.join('\n')} />
        <Button onPress={() => props.flow.finish()}>{t('actions.done')}</Button>
      </View>
    </Card>
  )
}

function PasswordStep(props: { readonly flow: TwoFactorSetupFlow }): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const { flow } = props
  const state = useFlowState(flow)
  const submit = (): void => void flow.submitPassword()
  return (
    <Card
      title={t('titles.twoFactorSetup')}
      subtitle={t('hints.confirmPassword')}
      step={state.step}
    >
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.password')}
          kind="current-password"
          autoFocus
          value={state.values.password}
          onChange={(value) => flow.setField('password', value)}
          error={state.fieldErrors.password}
          onSubmit={submit}
        />
        <Button busy={state.status === 'submitting'} onPress={submit}>
          {t('actions.continue')}
        </Button>
        <Button variant="secondary" onPress={() => flow.cancel()}>
          {t('actions.cancel')}
        </Button>
      </View>
    </Card>
  )
}

function ScanStep(props: {
  readonly flow: TwoFactorSetupFlow
  readonly renderQr?: ((uri: string) => ReactNode) | undefined
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const { flow } = props
  const state = useFlowState(flow)
  const uri = state.data?.totpURI
  const digits = state.data?.digits ?? 6
  const confirm = (): void => void flow.confirm()
  return (
    <Card title={t('titles.scan')} subtitle={t('hints.scan', { digits })} step="scan">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        {uri && props.renderQr ? props.renderQr(uri) : null}
        {state.data?.secret ? (
          <View style={s.field}>
            <Text style={s.hint}>{t('labels.manualKey')}</Text>
            <Text selectable style={s.secret}>
              {state.data.secret}
            </Text>
          </View>
        ) : null}
        <Field
          label={t('labels.code')}
          kind="code"
          numeric
          maxLength={digits}
          autoFocus
          value={state.values.code}
          onChange={(value) => flow.setField('code', value)}
          error={state.fieldErrors.code}
          onSubmit={confirm}
        />
        <Button busy={state.status === 'submitting'} onPress={confirm}>
          {t('actions.verify')}
        </Button>
        <Button variant="secondary" onPress={() => flow.cancel()}>
          {t('actions.cancel')}
        </Button>
      </View>
    </Card>
  )
}

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
export function TwoFactorSetup(props: TwoFactorSetupProps): ReactNode {
  const { client, t, features } = useAuthUI()
  const s = useStyles()
  const { enabled, requirePassword = features.hasPassword !== false } = props
  const flow = useFlowInstance(
    () => twoFactorSetupFlow(client, { enabled, requirePassword }),
    enabled,
    requirePassword,
  )
  const state = useFlowState(flow)
  if (state.step === 'backup')
    return <BackupCodes flow={flow} codes={state.data?.backupCodes ?? []} />
  if (state.step === 'scan') return <ScanStep flow={flow} renderQr={props.renderQr} />
  if (state.step === 'enable' || state.step === 'disable' || state.step === 'regenerate') {
    return <PasswordStep flow={flow} />
  }
  const on = state.step === 'on'
  const busy = state.status === 'submitting'
  return (
    <Card title={t('titles.twoFactorSetup')} step={state.step}>
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        <Text style={s.badge}>{t(on ? 'labels.twoFactorOn' : 'labels.twoFactorOff')}</Text>
        {on ? (
          <>
            <Button variant="secondary" busy={busy} onPress={() => flow.start('regenerate')}>
              {t('actions.regenerateCodes')}
            </Button>
            <Button variant="danger" disabled={busy} onPress={() => flow.start('disable')}>
              {t('actions.disableTwoFactor')}
            </Button>
          </>
        ) : (
          <Button busy={busy} onPress={() => flow.start('enable', props.method)}>
            {t('actions.enableTwoFactor')}
          </Button>
        )}
      </View>
    </Card>
  )
}
