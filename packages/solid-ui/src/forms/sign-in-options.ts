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
import h from '@solidjs/h'
import { type Accessor, createMemo, onSettled, untrack } from 'solid-js'
import { useAuthUI } from '../context'
import { Messages } from '../messages'
import { Button } from '../primitives'
import { useDone, useFlowState } from '../use-flow'
import { MagicLink } from './email'
import { EmailOtp, PhoneOtp } from './one-time-code'
import { Sso } from './sso'

/** The flow behind the provider and passkey buttons, with its state. */
export interface SignInOptionsView {
  readonly flow: SignInOptionsFlow
  readonly state: Accessor<ReturnType<SignInOptionsFlow['get']>>
}

/** Creates the options flow that sign-in and sign-up share. */
export function useSignInOptions(onSignedIn: () => void): SignInOptionsView {
  const { client, callbackURL, errorCallbackURL, passkey } = untrack(useAuthUI())
  const flow = signInOptionsFlow(client, {
    callbackURL,
    errorCallbackURL,
    passkey: passkey.signIn,
  })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  useDone(step, onSignedIn)
  return { flow, state }
}

/** The one-press ways to sign in: social providers, then a passkey. */
export function providerButtons(
  ui: Accessor<AuthUIValue>,
  { flow, state }: SignInOptionsView,
  /** Offer the passkey button, which only signs in people who have one. */
  offerPasskey: boolean,
): unknown {
  const { features } = untrack(ui)
  const messages = (): unknown => h(Messages, { error: () => state().error, notice: null })
  if (features.providers.length === 0 && !offerPasskey) {
    // One Tap has no button of its own, but its error shows here too.
    const failed = createMemo(() => state().error !== null)
    return () => (failed() ? h('div', { class: 'ag-providers' }, messages()) : null)
  }
  const busy = (): boolean => state().status === 'submitting'
  const button = (id: string, press: () => void, content: unknown): unknown =>
    h(
      Button,
      {
        type: 'button',
        variant: 'secondary',
        busy: () => busy() && state().values.pending === id,
        disabled: busy,
        onClick: (_event: unknown) => press(),
      },
      content,
    )
  const go = async (id: string): Promise<void> => {
    const url = await flow.social(id)
    if (url) untrack(ui).navigate(url)
  }
  return h('div', { class: 'ag-providers' }, [
    messages(),
    ...features.providers.map((provider) => {
      const icon = providerIcon(provider)
      return button(provider.id, () => void go(provider.id), [
        icon ? h('img', { class: 'ag-icon', src: icon, alt: '' }) : null,
        () => ui().t('actions.continueWith', { provider: provider.label }),
      ])
    }),
    offerPasskey
      ? button(
          'passkey',
          () => void flow.passkey(),
          () => ui().t('actions.usePasskey'),
        )
      : null,
  ])
}

/** The word between two groups of choices. */
export const divider = (ui: Accessor<AuthUIValue>): unknown =>
  h('p', { class: () => ui().cx('divider') }, () => ui().t('labels.or'))

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
export function methodButtons(
  ui: Accessor<AuthUIValue>,
  onPick: (method: SignInMethod) => void,
): unknown {
  const methods = signInMethods(untrack(ui).features)
  if (methods.length === 0) return null
  return h(
    'div',
    { class: 'ag-providers' },
    methods.map((method) =>
      h(
        Button,
        {
          type: 'button',
          variant: 'secondary',
          onClick: (_event: unknown) => onPick(method.id),
        },
        () => ui().t(method.label),
      ),
    ),
  )
}

/** The form of the way to sign in someone picked, with a way back. */
export function methodScreen(
  method: SignInMethod,
  options: { email: string; back: () => void; signedIn: () => void },
): unknown {
  const { email } = options
  const onBack = (_event: unknown): void => options.back()
  const onSignedIn = (_event: unknown): void => options.signedIn()
  if (method === 'magic-link') return h(MagicLink, { email, onBack })
  if (method === 'email-code') return h(EmailOtp, { email, onBack, onSignedIn })
  if (method === 'phone-code') return h(PhoneOtp, { onBack, onSignedIn })
  return h(Sso, { email, onBack })
}

/** Offers passkeys in the email field's autofill while the sign-in form shows. */
export function usePasskeyAutofill(flow: SignInOptionsFlow, on: boolean): void {
  onSettled(() => {
    if (on) void flow.autofill()
  })
}

/** Shows Google One Tap while the sign-in form shows, when the app asked for it. */
export function useOneTap(
  flow: SignInOptionsFlow,
  oneTap: OneTapSettings | undefined,
  beside: OneTapNeighbor,
): void {
  onSettled(() => flow.oneTap(oneTap, beside))
}
