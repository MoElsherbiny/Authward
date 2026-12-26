import { consentFlow, logoutFlow, scopeText } from '@authward/ui-core'
import { type DefineSetupFnComponent, h, onMounted } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Stack } from '../primitives'
import { details, requestStep } from '../request-parts'
import { useFlowState } from '../use-flow'

/** Settings for {@link Consent}. */
export interface ConsentProps {
  /** The value of `?consent_request=` on your consent page. */
  readonly consentRequest: string | null | undefined
}

/**
 * The consent page of the OpenID provider: which app asks, for what, and where the answer
 * goes. It warns about apps nobody checked and about programs on the user's own device.
 */
export const Consent: DefineSetupFnComponent<ConsentProps> = defineScreen<ConsentProps>(
  ({ consentRequest }) => {
    const ui = useAuthUI()
    const flow = consentFlow(ui.value.client, { consentRequest })
    const state = useFlowState(flow)
    const load = (): void => void flow.load()
    onMounted(load)
    const answer = async (send: () => Promise<string | null>): Promise<void> => {
      const url = await send()
      if (url) ui.value.navigate(url)
    }
    return () => {
      const { t, cx } = ui.value
      const current = state.value
      const { data } = current
      const app = data?.clientName ?? ''
      const other = requestStep(ui.value, current, {
        title: app ? t('titles.consent', { app }) : t('labels.loading'),
        done: t('titles.redirecting'),
        onRetry: load,
      })
      if (other || !data) return other
      const busy = current.status === 'submitting'
      return h(Card, { title: t('titles.consent', { app }), step: 'ready' }, () =>
        h(Stack, null, () => [
          h(Messages, { error: current.error, notice: null }),
          data.verified ? null : h('p', { class: cx('hint') }, t('hints.consentUnverified')),
          data.onDevice ? h('p', { class: cx('hint') }, t('hints.consentOnDevice')) : null,
          ...(data.scopes.length > 0
            ? [
                h('p', { class: cx('label') }, t('hints.consentScopes')),
                h(
                  'ul',
                  { class: 'ag-scopes' },
                  data.scopes.map((scope) => h('li', { key: scope }, scopeText(t, scope))),
                ),
              ]
            : []),
          details([
            [t('labels.vouchedBy'), data.clientHost],
            [t('labels.resource'), data.resource],
            [t('labels.goesTo'), data.redirectOrigin],
          ]),
          h(Button, { type: 'button', busy, onClick: () => void answer(flow.accept) }, () =>
            t('actions.allow'),
          ),
          h(
            Button,
            {
              type: 'button',
              variant: 'secondary',
              disabled: busy,
              onClick: () => void answer(flow.deny),
            },
            () => t('actions.deny'),
          ),
        ]),
      )
    }
  },
  {
    name: 'Consent',
    props: ['consentRequest'],
    settings: ({ consentRequest }) => [consentRequest],
  },
)

/** Settings for {@link Logout}. */
export interface LogoutProps {
  /** The value of `?logout_request=` on your sign-out page. */
  readonly logoutRequest: string | null | undefined
  /** Where "Stay signed in" goes. */
  readonly homeURL?: string | undefined
}

/** Asks before it signs someone out for another app, since any site can link here. */
export const Logout: DefineSetupFnComponent<LogoutProps> = defineScreen<LogoutProps>(
  (props) => {
    const ui = useAuthUI()
    const flow = logoutFlow(ui.value.client, { logoutRequest: props.logoutRequest })
    const state = useFlowState(flow)
    const load = (): void => void flow.load()
    onMounted(load)
    const confirm = async (): Promise<void> => {
      const url = await flow.confirm()
      if (url) ui.value.navigate(url)
    }
    return () => {
      const { t } = ui.value
      const current = state.value
      const app = current.data?.clientName
      const title = app ? t('titles.logoutFrom', { app }) : t('titles.logout')
      const page = { title, done: t('titles.signedOut'), onRetry: load }
      const other = requestStep(ui.value, current, page)
      if (other) return other
      return h(Card, { title, subtitle: t('hints.logout'), step: 'ready' }, () =>
        h(Stack, null, () => [
          h(Messages, { error: current.error, notice: null }),
          h(
            Button,
            {
              type: 'button',
              busy: current.status === 'submitting',
              onClick: () => void confirm(),
            },
            () => t('actions.signOut'),
          ),
          h(NavLink, { href: props.homeURL, label: t('actions.stay') }),
        ]),
      )
    }
  },
  {
    name: 'Logout',
    props: ['logoutRequest', 'homeURL'],
    settings: ({ logoutRequest }) => [logoutRequest],
  },
)
