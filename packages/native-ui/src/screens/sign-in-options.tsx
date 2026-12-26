import {
  providerIcon,
  type SignInMethod,
  type SignInOptionsFlow,
  signInMethods,
  signInOptionsFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { type AuthUIValue, useAuthUI } from '../context'
import { Button, Messages, useStyles } from '../primitives'
import { useFlowState } from '../use-flow'
import { MagicLink } from './email'
import { EmailOtp, PhoneOtp } from './one-time-code'
import { Sso } from './sso'

/** Creates the flow behind the provider and passkey buttons. */
export function optionsFlow({ client, native, passkey }: AuthUIValue): SignInOptionsFlow {
  return signInOptionsFlow(client, {
    signInSocial: native.signInSocial,
    passkey: passkey.signIn,
  })
}

/** The one-press ways to sign in: social providers, then a passkey. */
export function ProviderButtons(props: {
  readonly flow: SignInOptionsFlow
  /** Offer the passkey button, which only signs in people who have one. */
  readonly offerPasskey: boolean
}): ReactNode {
  const { t, features } = useAuthUI()
  const s = useStyles()
  const { flow } = props
  const state = useFlowState(flow)
  if (features.providers.length === 0 && !props.offerPasskey) return null
  const busy = state.status === 'submitting'
  const { pending } = state.values
  return (
    <View style={s.field}>
      <Messages error={state.error} notice={null} />
      {features.providers.map((provider) => {
        const icon = providerIcon(provider)
        return (
          <Button
            key={provider.id}
            variant="secondary"
            busy={busy && pending === provider.id}
            disabled={busy}
            icon={icon?.startsWith('https:') ? icon : null}
            onPress={() => void flow.social(provider.id)}
          >
            {t('actions.continueWith', { provider: provider.label })}
          </Button>
        )
      })}
      {props.offerPasskey ? (
        <Button
          variant="secondary"
          busy={busy && pending === 'passkey'}
          disabled={busy}
          onPress={() => void flow.passkey()}
        >
          {t('actions.usePasskey')}
        </Button>
      ) : null}
    </View>
  )
}

/** The word between two groups of choices. */
export function Divider(): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return <Text style={s.divider}>{t('labels.or')}</Text>
}

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
export function MethodButtons(props: {
  readonly onPick: (method: SignInMethod) => void
}): ReactNode {
  const { t, features } = useAuthUI()
  const s = useStyles()
  const methods = signInMethods(features)
  if (methods.length === 0) return null
  return (
    <View style={s.field}>
      {methods.map((method) => (
        <Button key={method.id} variant="secondary" onPress={() => props.onPick(method.id)}>
          {t(method.label)}
        </Button>
      ))}
    </View>
  )
}

/** The form of the way to sign in someone picked, with a way back. */
export function MethodScreen(props: {
  readonly method: SignInMethod
  readonly email: string
  readonly onBack: () => void
  readonly onSignedIn?: (() => void) | undefined
}): ReactNode {
  const { method, email, onBack, onSignedIn } = props
  if (method === 'magic-link') return <MagicLink email={email} onBack={onBack} />
  if (method === 'email-code') {
    return <EmailOtp email={email} onBack={onBack} onSignedIn={onSignedIn} />
  }
  if (method === 'phone-code') return <PhoneOtp onBack={onBack} onSignedIn={onSignedIn} />
  return <Sso email={email} onBack={onBack} onSignedIn={onSignedIn} />
}
