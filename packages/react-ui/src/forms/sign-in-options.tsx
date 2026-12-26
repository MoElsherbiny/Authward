import {
  type OneTapNeighbor,
  type OneTapSettings,
  providerIcon,
  type SignInMethod,
  type SignInOptionsFlow,
  settingsKey,
  signInMethods,
  signInOptionsFlow,
} from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { useAuthUI } from '../context'
import { Button, Messages } from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'
import { MagicLink } from './email'
import { EmailOtp, PhoneOtp } from './one-time-code'
import { Sso } from './sso'

/** The flow behind the provider and passkey buttons, shared by sign-in and sign-up. */
export function useSignInOptions(onSignedIn: (() => void) | undefined): {
  readonly flow: SignInOptionsFlow
  readonly state: ReturnType<SignInOptionsFlow['get']>
} {
  const { client, callbackURL, errorCallbackURL, passkey } = useAuthUI()
  const flow = useFlowInstance(
    () => signInOptionsFlow(client, { callbackURL, errorCallbackURL, passkey: passkey.signIn }),
    callbackURL,
    errorCallbackURL,
  )
  const state = useFlowState(flow)
  useDone(state.step, onSignedIn)
  return { flow, state }
}

/** The one-press ways to sign in: social providers, then a passkey. */
export function ProviderButtons(props: {
  readonly flow: SignInOptionsFlow
  /** Offer the passkey button, which only signs in people who have one. */
  readonly offerPasskey: boolean
}): ReactNode {
  const { t, features, navigate } = useAuthUI()
  const { flow } = props
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  // One Tap has no button of its own, but its error shows here too.
  if (features.providers.length === 0 && !props.offerPasskey && !state.error) return null
  const go = async (id: string): Promise<void> => {
    const url = await flow.social(id)
    if (url) navigate(url)
  }
  return (
    <div className="ag-providers">
      <Messages error={state.error} notice={null} />
      {features.providers.map((provider) => {
        const icon = providerIcon(provider)
        return (
          <Button
            key={provider.id}
            type="button"
            variant="secondary"
            busy={busy && state.values.pending === provider.id}
            disabled={busy}
            onClick={() => void go(provider.id)}
          >
            {icon ? <img className="ag-icon" src={icon} alt="" /> : null}
            {t('actions.continueWith', { provider: provider.label })}
          </Button>
        )
      })}
      {props.offerPasskey ? (
        <Button
          type="button"
          variant="secondary"
          busy={busy && state.values.pending === 'passkey'}
          disabled={busy}
          onClick={() => void flow.passkey()}
        >
          {t('actions.usePasskey')}
        </Button>
      ) : null}
    </div>
  )
}

/** The word between two groups of choices. */
export function Divider(): ReactNode {
  const { t, cx } = useAuthUI()
  return <p className={cx('divider')}>{t('labels.or')}</p>
}

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
export function MethodButtons(props: {
  readonly onPick: (method: SignInMethod) => void
}): ReactNode {
  const { t, features } = useAuthUI()
  const methods = signInMethods(features)
  if (methods.length === 0) return null
  return (
    <div className="ag-providers">
      {methods.map((method) => (
        <Button
          key={method.id}
          type="button"
          variant="secondary"
          onClick={() => props.onPick(method.id)}
        >
          {t(method.label)}
        </Button>
      ))}
    </div>
  )
}

/** The form of the way to sign in someone picked, with a way back. */
export function MethodScreen(props: {
  readonly method: SignInMethod
  readonly email: string
  readonly onBack: () => void
  readonly onSignedIn: (() => void) | undefined
}): ReactNode {
  const { method, email, onBack, onSignedIn } = props
  if (method === 'magic-link') return <MagicLink email={email} onBack={onBack} />
  if (method === 'email-code') {
    return <EmailOtp email={email} onBack={onBack} onSignedIn={onSignedIn} />
  }
  if (method === 'phone-code') return <PhoneOtp onBack={onBack} onSignedIn={onSignedIn} />
  return <Sso email={email} onBack={onBack} />
}

/** Offers passkeys in the email field's autofill while the sign-in form shows. */
export function usePasskeyAutofill(flow: SignInOptionsFlow, on: boolean): void {
  useEffect(() => {
    if (on) void flow.autofill()
  }, [flow, on])
}

/** Shows Google One Tap while the sign-in form shows, when the app asked for it. */
export function useOneTap(
  flow: SignInOptionsFlow,
  oneTap: OneTapSettings | undefined,
  beside: OneTapNeighbor,
): void {
  const key = settingsKey(oneTap)
  // biome-ignore lint/correctness/useExhaustiveDependencies: equal settings must not prompt again
  useEffect(() => flow.oneTap(oneTap, beside), [flow, beside, key])
}
