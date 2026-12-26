import {
  type AuthUIValue,
  linkedAccountsFlow,
  type ProviderOption,
  type SessionItem,
  sessionsFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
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

function SessionsScreen(props: SessionsProps): SolidElement {
  const ui = useAuthUI()
  const flow = sessionsFlow(untrack(ui).client, { currentSessionId: props.currentSessionId })
  const state = useListState(flow)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const row = (item: SessionItem): unknown => {
    const current = state()
    const when = formatDate(ui().locale.code, item.lastActiveAt ?? item.createdAt)
    return listItem(
      ui,
      deviceName(t, item),
      item.current ? t('labels.thisDevice') : t('labels.lastActive', { date: when }),
      [
        item.current
          ? h('span', { class: 'ag-badge' }, t('labels.thisDevice'))
          : h(ConfirmButton, {
              label: t('actions.signOutDevice'),
              busy: current.pending === item.id,
              disabled: current.pending !== null,
              onConfirm: (_event: unknown) => void flow.revoke(item.id),
            }),
      ],
    )
  }
  return h(Card, { title: () => t('titles.sessions'), step: 'sessions' }, () =>
    h('div', { class: () => ui().cx('form') }, [
      listStatusLine(ui, state),
      () => {
        const current = state()
        const others = current.items.filter((item) => !item.current).length
        return [
          current.items.length > 0 ? h('ul', { class: 'ag-list' }, current.items.map(row)) : null,
          current.status === 'ready' && others === 0
            ? h('p', { class: () => ui().cx('hint') }, t('labels.noSessions'))
            : null,
          others > 0
            ? h(ConfirmButton, {
                label: t('actions.signOutOthers'),
                busy: current.pending === '*',
                disabled: current.pending !== null,
                onConfirm: (_event: unknown) => void flow.revokeOthers(),
              })
            : null,
        ]
      },
    ]),
  ) as unknown as SolidElement
}

/**
 * Lists the devices signed in to this account. Other devices can be signed out one by
 * one or all at once, each after a second press. Device names come from a fixed list,
 * never from the raw browser text.
 */
export const Sessions: (props: SessionsProps) => SolidElement = keyed(SessionsScreen, (props) => [
  props.currentSessionId,
])

/** Settings for {@link LinkedAccounts}. */
export interface LinkedAccountsProps {
  /** Providers people can connect. Default: the ones the server has on. */
  readonly providers?: readonly ProviderOption[] | undefined
  /** Where the provider sends people back. Default: the provider's `callbackURL`. */
  readonly callbackURL?: string | undefined
  /** Opens the provider's page. Default: the provider's `navigate`. Only `https` addresses arrive here. */
  readonly navigate?: ((url: string) => void) | undefined
}

function LinkedAccountsScreen(props: LinkedAccountsProps): SolidElement {
  const ui = useAuthUI()
  const { client, callbackURL } = untrack(ui)
  const flow = linkedAccountsFlow(client, { callbackURL: props.callbackURL ?? callbackURL })
  const state = useListState(flow)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const connect = async (id: string): Promise<void> => {
    const url = await flow.link(id)
    if (url) (props.navigate ?? untrack(ui).navigate)(url)
  }
  const providers = (): readonly ProviderOption[] => props.providers ?? ui().features.providers
  const label = (id: string): string =>
    id === 'credential'
      ? t('labels.passwordMethod')
      : (providers().find((item) => item.id === id)?.label ?? id)
  return h(Card, { title: () => t('titles.linkedAccounts'), step: 'accounts' }, () =>
    h('div', { class: () => ui().cx('form') }, [
      listStatusLine(ui, state),
      () => {
        const current = state()
        const linked = new Set(current.items.map((item) => item.providerId))
        const busy = current.pending !== null
        return [
          current.items.length > 0
            ? h(
                'ul',
                { class: 'ag-list' },
                current.items.map((item) =>
                  listItem(ui, label(item.providerId), null, [
                    h(ConfirmButton, {
                      label: t('actions.unlink'),
                      busy: current.pending === item.id,
                      disabled: busy,
                      onConfirm: (_event: unknown) => void flow.unlink(item),
                    }),
                  ]),
                ),
              )
            : null,
          ...providers()
            .filter((item) => !linked.has(item.id))
            .map((item) =>
              h(
                Button,
                {
                  type: 'button',
                  variant: 'secondary',
                  busy: current.pending === item.id,
                  disabled: busy,
                  onClick: (_event: unknown) => void connect(item.id),
                },
                () => t('actions.link', { provider: item.label }),
              ),
            ),
        ]
      },
    ]),
  ) as unknown as SolidElement
}

/**
 * Lists the ways to sign in: password and connected providers. The last one can't be
 * removed, so nobody locks themselves out.
 */
export const LinkedAccounts: (props: LinkedAccountsProps) => SolidElement = keyed(
  LinkedAccountsScreen,
  (props, ui) => [props.callbackURL ?? ui.callbackURL],
)
