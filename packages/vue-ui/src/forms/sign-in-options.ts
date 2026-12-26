import {
  type AuthUIValue,
  type OneTapNeighbor,
  type OneTapSettings,
  providerIcon,
  type SignInMethod,
  type SignInOptionsFlow,
  signInMethods,
  signInOptionsFlow,
} from '@authward/ui-core'
import { h, onMounted, onUnmounted, type ShallowRef, type VNodeChild } from 'vue'
import { useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import { MagicLink } from './email'
import { EmailOtp, PhoneOtp } from './one-time-code'
import { Sso } from './sso'

type State = ReturnType<SignInOptionsFlow['get']>

/** The flow behind the provider and passkey buttons, shared by sign-in and sign-up. */
export function useSignInOptions(onSignedIn: () => void): {
  readonly flow: SignInOptionsFlow
  readonly state: Readonly<ShallowRef<State>>
} {
  const { client, callbackURL, errorCallbackURL, passkey } = useAuthUI().value
  const flow = signInOptionsFlow(client, {
    callbackURL,
    errorCallbackURL,
    passkey: passkey.signIn,
  })
  const state = useFlowState(flow)
  useDone(state, onSignedIn)
  return { flow, state }
}

/** The one-press ways to sign in: social providers, then a passkey. */
export function providerButtons(
  ui: AuthUIValue,
  flow: SignInOptionsFlow,
  state: State,
  /** Offer the passkey button, which only signs in people who have one. */
  offerPasskey: boolean,
): VNodeChild {
  const { t, features, navigate } = ui
  // One Tap has no button of its own, but its error shows here too.
  if (features.providers.length === 0 && !offerPasskey && !state.error) return null
  const busy = state.status === 'submitting'
  const button = (id: string, onClick: () => void, content: VNodeChild[]): VNodeChild =>
    h(
      Button,
      {
        key: id,
        type: 'button',
        variant: 'secondary',
        busy: busy && state.values.pending === id,
        disabled: busy,
        onClick,
      },
      () => content,
    )
  const go = async (id: string): Promise<void> => {
    const url = await flow.social(id)
    if (url) navigate(url)
  }
  return h('div', { class: 'ag-providers' }, [
    h(Messages, { error: state.error, notice: null }),
    ...features.providers.map((provider) => {
      const icon = providerIcon(provider)
      return button(provider.id, () => void go(provider.id), [
        icon ? h('img', { class: 'ag-icon', src: icon, alt: '' }) : null,
        t('actions.continueWith', { provider: provider.label }),
      ])
    }),
    offerPasskey ? button('passkey', () => void flow.passkey(), [t('actions.usePasskey')]) : null,
  ])
}

/** The word between two groups of choices. */
export const divider = (ui: AuthUIValue): VNodeChild =>
  h('p', { class: ui.cx('divider') }, ui.t('labels.or'))

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
export function methodButtons(ui: AuthUIValue, onPick: (method: SignInMethod) => void): VNodeChild {
  const methods = signInMethods(ui.features)
  if (methods.length === 0) return null
  return h(
    'div',
    { class: 'ag-providers' },
    methods.map((method) =>
      h(
        Button,
        {
          key: method.id,
          type: 'button',
          variant: 'secondary',
          onClick: () => onPick(method.id),
        },
        () => ui.t(method.label),
      ),
    ),
  )
}

/** The form of the way to sign in someone picked, with a way back. */
export function methodScreen(
  method: SignInMethod,
  props: { email: string; onBack: () => void; onSignedIn: () => void },
): VNodeChild {
  const { email, onBack, onSignedIn } = props
  if (method === 'magic-link') return h(MagicLink, { email, onBack })
  if (method === 'email-code') return h(EmailOtp, { email, onBack, onSignedIn })
  if (method === 'phone-code') return h(PhoneOtp, { onBack, onSignedIn })
  return h(Sso, { email, onBack })
}

/** Offers passkeys in the email field's autofill while the sign-in form shows. */
export function usePasskeyAutofill(flow: SignInOptionsFlow, on: boolean): void {
  onMounted(() => {
    if (on) void flow.autofill()
  })
}

/** Shows Google One Tap while the sign-in form shows, when the app asked for it. */
export function useOneTap(
  flow: SignInOptionsFlow,
  oneTap: OneTapSettings | undefined,
  beside: OneTapNeighbor,
): void {
  let close: (() => void) | undefined
  onMounted(() => {
    close = flow.oneTap(oneTap, beside)
  })
  onUnmounted(() => close?.())
}
