import { type TwoFactorData, twoFactorFlow, twoFactorView } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { Checkbox, NavLink } from '../controls'
import { Button, Card, Field, LinkButton, Messages, ResendButton, useStyles } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link TwoFactor}. */
export interface TwoFactorProps {
  /** The step to finish: a sign-in flow's `data`, or `route.challenge` after a redirect. */
  readonly challenge: TwoFactorData
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: (() => void) | undefined
  /** Goes back to the first step. Without it, a link to the sign-in page shows. */
  readonly onCancel?: (() => void) | undefined
  /** Offer "trust this device". Default: when the server can remember devices. */
  readonly offerTrustDevice?: boolean | undefined
}

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
export function TwoFactor(props: TwoFactorProps): ReactNode {
  const { client, t, links, passkey, features } = useAuthUI()
  const s = useStyles()
  const { challenge } = props
  const flow = useFlowInstance(
    () => twoFactorFlow(client, { challenge, passkey: passkey.signIn }),
    challenge,
  )
  const state = useFlowState(flow)
  const [trust, setTrust] = useState(false)
  useDone(state.step, props.onSignedIn)
  if (state.step === 'done') return <Card title={t('titles.done')} step="done" />
  const view = twoFactorView(state.data ?? challenge, {
    canUsePasskey: passkey.signIn !== undefined,
    trustDeviceDays: features.trustDeviceDays,
    offerTrustDevice: props.offerTrustDevice,
  })
  const { method, passkeyOnly, trustDays } = view
  const busy = state.status === 'submitting'
  const submit = (): void => void (passkeyOnly ? flow.passkey() : flow.submit(trust))
  return (
    <Card title={t('titles.twoFactor')} subtitle={t(`hints.${method}`)} step="two-factor">
      <View style={s.form}>
        <Messages error={state.error} notice={state.notice} />
        {passkeyOnly ? null : (
          <Field
            key={method}
            label={t(`methods.${method}`)}
            kind="code"
            numeric={method !== 'backup-code'}
            value={state.values.code}
            onChange={(value) => flow.setField('code', value)}
            error={state.fieldErrors.code}
            onSubmit={submit}
            autoFocus
          />
        )}
        {trustDays > 0 ? (
          <Checkbox
            label={t('labels.trustDevice', { count: trustDays })}
            checked={trust}
            onChange={setTrust}
          />
        ) : null}
        <Button busy={busy} onPress={submit}>
          {t(passkeyOnly ? 'actions.usePasskey' : 'actions.verify')}
        </Button>
        {view.sends ? (
          <ResendButton resendIn={state.resendIn} busy={busy} onSend={() => void flow.sendCode()} />
        ) : null}
        {view.others.map((other) => (
          <LinkButton
            key={other}
            label={t(`methods.${other}`)}
            onPress={() => void flow.switchMethod(other)}
          />
        ))}
        {props.onCancel ? (
          <LinkButton label={t('actions.back')} onPress={props.onCancel} />
        ) : (
          <NavLink href={links.signIn} label={t('actions.back')} />
        )}
      </View>
    </Card>
  )
}
