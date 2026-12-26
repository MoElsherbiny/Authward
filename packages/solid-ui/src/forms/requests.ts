import {
  type AuthUIValue,
  type ConsentData,
  consentFlow,
  logoutFlow,
  scopeText,
} from '@authward/ui-core'
import h from '@solidjs/h'
import {
  type Accessor,
  createMemo,
  onSettled,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Stack } from '../primitives'
import { details, requestStep } from '../request-parts'
import { useFlowState } from '../use-flow'

/** Settings for {@link Consent}. */
export interface ConsentProps {
  /** The value of `?consent_request=` on your consent page. */
  readonly consentRequest: string | null | undefined
}

/** What the app asks for, and what to be careful about. */
function consentFacts(ui: Accessor<AuthUIValue>, data: ConsentData): unknown[] {
  const { t, cx } = ui()
  return [
    data.verified ? null : h('p', { class: cx('hint') }, t('hints.consentUnverified')),
    data.onDevice ? h('p', { class: cx('hint') }, t('hints.consentOnDevice')) : null,
    ...(data.scopes.length > 0
      ? [
          h('p', { class: cx('label') }, t('hints.consentScopes')),
          h(
            'ul',
            { class: 'ag-scopes' },
            data.scopes.map((scope) => h('li', {}, scopeText(t, scope))),
          ),
        ]
      : []),
    details([
      [t('labels.vouchedBy'), data.clientHost],
      [t('labels.resource'), data.resource],
      [t('labels.goesTo'), data.redirectOrigin],
    ]),
  ]
}

function ConsentScreen(props: ConsentProps): SolidElement {
  const ui = useAuthUI()
  const flow = consentFlow(untrack(ui).client, { consentRequest: props.consentRequest })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const load = (): void => void flow.load()
  onSettled(load)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const busy = (): boolean => state().status === 'submitting'
  const answer = async (send: () => Promise<string | null>): Promise<void> => {
    const url = await send()
    if (url) untrack(ui).navigate(url)
  }
  const title = (): string => {
    const app = state().data?.clientName
    return app ? t('titles.consent', { app }) : t('labels.loading')
  }
  const question = (data: ConsentData): unknown =>
    h(Card, { title, step: 'ready' }, () =>
      h(Stack, {}, [
        h(Messages, { error: () => state().error, notice: null }),
        () => consentFacts(ui, data),
        h(
          Button,
          { type: 'button', busy, onClick: (_event: unknown) => void answer(flow.accept) },
          () => t('actions.allow'),
        ),
        h(
          Button,
          {
            type: 'button',
            variant: 'secondary',
            disabled: busy,
            onClick: (_event: unknown) => void answer(flow.deny),
          },
          () => t('actions.deny'),
        ),
      ]),
    )
  return switching(() => {
    const now = step()
    const { data } = untrack(state)
    if (now === 'ready') return data ? question(data) : null
    const done = (): string => t('titles.redirecting')
    return requestStep(ui, now, { title, done, error: () => state().error, retry: load })
  })
}

/**
 * The consent page of the OpenID provider: which app asks, for what, and where the answer
 * goes. It warns about apps nobody checked and about programs on the user's own device.
 */
export const Consent: (props: ConsentProps) => SolidElement = keyed(ConsentScreen, (props) => [
  props.consentRequest,
])

/** Settings for {@link Logout}. */
export interface LogoutProps {
  /** The value of `?logout_request=` on your sign-out page. */
  readonly logoutRequest: string | null | undefined
  /** Where "Stay signed in" goes. */
  readonly homeURL?: string | undefined
}

function LogoutScreen(props: LogoutProps): SolidElement {
  const ui = useAuthUI()
  const flow = logoutFlow(untrack(ui).client, { logoutRequest: props.logoutRequest })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const load = (): void => void flow.load()
  onSettled(load)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const confirm = async (): Promise<void> => {
    const url = await flow.confirm()
    if (url) untrack(ui).navigate(url)
  }
  const title = (): string => {
    const app = state().data?.clientName
    return app ? t('titles.logoutFrom', { app }) : t('titles.logout')
  }
  const question = (): unknown =>
    h(Card, { title, subtitle: () => t('hints.logout'), step: 'ready' }, () =>
      h(Stack, {}, [
        h(Messages, { error: () => state().error, notice: null }),
        h(
          Button,
          {
            type: 'button',
            busy: () => state().status === 'submitting',
            onClick: (_event: unknown) => void confirm(),
          },
          () => t('actions.signOut'),
        ),
        h(NavLink, { href: () => props.homeURL, label: () => t('actions.stay') }),
      ]),
    )
  return switching(() => {
    const now = step()
    if (now === 'ready') return question()
    const done = (): string => t('titles.signedOut')
    return requestStep(ui, now, { title, done, error: () => state().error, retry: load })
  })
}

/** Asks before it signs someone out for another app, since any site can link here. */
export const Logout: (props: LogoutProps) => SolidElement = keyed(LogoutScreen, (props) => [
  props.logoutRequest,
])
