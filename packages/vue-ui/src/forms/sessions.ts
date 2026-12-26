import {
  type AuthUIValue,
  linkedAccountsFlow,
  type ProviderOption,
  type SessionItem,
  sessionsFlow,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { ConfirmButton, formatDate, listItem, listStatusLine } from '../list-parts'
import { Button, Card } from '../primitives'
import { useListState } from '../use-flow'

/** Settings for {@link Sessions}. */
export interface SessionsProps {
  /** The id of this device's session, so it is marked and can't be signed out from the list. */
  readonly currentSessionId?: string | null | undefined
}

function deviceName(t: AuthUIValue['t'], item: SessionItem): string {
  const { browser, os } = item.device
  if (browser && os) return t('labels.deviceOn', { browser, os })
  return browser ?? os ?? t('labels.unknownDevice')
}

/**
 * Lists the devices signed in to this account. Other devices can be signed out one by
 * one or all at once, each after a second press. Device names come from a fixed list,
 * never from the raw browser text.
 */
export const Sessions: DefineSetupFnComponent<SessionsProps> = defineScreen<SessionsProps>(
  (props) => {
    const ui = useAuthUI()
    const flow = sessionsFlow(ui.value.client, { currentSessionId: props.currentSessionId })
    const state = useListState(flow)
    return () => {
      const { t, locale } = ui.value
      const current = state.value
      const busy = current.pending !== null
      const others = current.items.filter((item) => !item.current).length
      const row = (item: SessionItem) =>
        listItem(
          ui.value,
          item.id,
          deviceName(t, item),
          item.current
            ? t('labels.thisDevice')
            : t('labels.lastActive', {
                date: formatDate(locale.code, item.lastActiveAt ?? item.createdAt),
              }),
          [
            item.current
              ? h('span', { class: 'ag-badge' }, t('labels.thisDevice'))
              : h(ConfirmButton, {
                  label: t('actions.signOutDevice'),
                  busy: current.pending === item.id,
                  disabled: busy,
                  onConfirm: () => void flow.revoke(item.id),
                }),
          ],
        )
      return h(Card, { title: t('titles.sessions'), step: 'sessions' }, () =>
        h('div', { class: ui.value.cx('form') }, [
          ...listStatusLine(ui.value, current),
          current.items.length > 0 ? h('ul', { class: 'ag-list' }, current.items.map(row)) : null,
          current.status === 'ready' && others === 0
            ? h('p', { class: ui.value.cx('hint') }, t('labels.noSessions'))
            : null,
          others > 0
            ? h(ConfirmButton, {
                label: t('actions.signOutOthers'),
                busy: current.pending === '*',
                disabled: busy,
                onConfirm: () => void flow.revokeOthers(),
              })
            : null,
        ]),
      )
    }
  },
  {
    name: 'SessionList',
    props: ['currentSessionId'],
    settings: ({ currentSessionId }) => [currentSessionId],
  },
)

/** Settings for {@link LinkedAccounts}. */
export interface LinkedAccountsProps {
  /** Providers people can connect. Default: the ones the server has on. */
  readonly providers?: readonly ProviderOption[] | undefined
  /** Where the provider sends people back. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
  /** Opens the provider's page. Default: the provider's `navigate`. Only `https` addresses arrive here. */
  readonly navigate?: ((url: string) => void) | undefined
}

/**
 * Lists the ways to sign in: password and connected providers. The last one can't be
 * removed, so nobody locks themselves out.
 */
export const LinkedAccounts: DefineSetupFnComponent<LinkedAccountsProps> =
  defineScreen<LinkedAccountsProps>(
    (props) => {
      const ui = useAuthUI()
      const flow = linkedAccountsFlow(ui.value.client, {
        callbackURL: props.callbackURL ?? ui.value.callbackURL,
      })
      const state = useListState(flow)
      const connect = async (id: string): Promise<void> => {
        const url = await flow.link(id)
        if (url) (props.navigate ?? ui.value.navigate)(url)
      }
      return () => {
        const { t } = ui.value
        const current = state.value
        const providers = props.providers ?? ui.value.features.providers
        const label = (id: string): string =>
          id === 'credential'
            ? t('labels.passwordMethod')
            : (providers.find((item) => item.id === id)?.label ?? id)
        const linked = new Set(current.items.map((item) => item.providerId))
        return h(Card, { title: t('titles.linkedAccounts'), step: 'accounts' }, () =>
          h('div', { class: ui.value.cx('form') }, [
            ...listStatusLine(ui.value, current),
            current.items.length > 0
              ? h(
                  'ul',
                  { class: 'ag-list' },
                  current.items.map((item) =>
                    listItem(ui.value, item.id, label(item.providerId), null, [
                      h(ConfirmButton, {
                        label: t('actions.unlink'),
                        busy: current.pending === item.id,
                        disabled: current.pending !== null,
                        onConfirm: () => void flow.unlink(item),
                      }),
                    ]),
                  ),
                )
              : null,
            ...providers
              .filter((item) => !linked.has(item.id))
              .map((item) =>
                h(
                  Button,
                  {
                    key: item.id,
                    type: 'button',
                    variant: 'secondary',
                    busy: current.pending === item.id,
                    disabled: current.pending !== null,
                    onClick: () => void connect(item.id),
                  },
                  () => t('actions.link', { provider: item.label }),
                ),
              ),
          ]),
        )
      }
    },
    {
      name: 'LinkedAccounts',
      props: ['providers', 'callbackURL', 'navigate'],
      settings: (props, ui) => [props.callbackURL ?? ui.callbackURL],
    },
  )
