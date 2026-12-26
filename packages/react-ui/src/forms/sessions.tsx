import {
  linkedAccountsFlow,
  type ProviderOption,
  type SessionItem,
  sessionsFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, ListItem, ListStatusLine } from '../list-parts'
import { Button, Card, Stack } from '../primitives'
import { useFlowInstance, useListState } from '../use-flow'

/** Settings for {@link Sessions}. */
export interface SessionsProps {
  /** The id of this device's session, so it is marked and can't be signed out from the list. */
  readonly currentSessionId?: string | null | undefined
}

function deviceName(
  t: (key: string, values?: Readonly<Record<string, string | number>>) => string,
  item: SessionItem,
): string {
  const { browser, os } = item.device
  if (browser && os) return t('labels.deviceOn', { browser, os })
  return browser ?? os ?? t('labels.unknownDevice')
}

/**
 * Lists the devices signed in to this account. Other devices can be signed out one by
 * one or all at once, each after a second press. Device names come from a fixed list,
 * never from the raw browser text.
 */
export function Sessions(props: SessionsProps): ReactNode {
  const { client, t, locale, cx } = useAuthUI()
  const { currentSessionId } = props
  const flow = useFlowInstance(() => sessionsFlow(client, { currentSessionId }), currentSessionId)
  const state = useListState(flow)
  const others = state.items.filter((item) => !item.current).length
  return (
    <Card title={t('titles.sessions')} step="sessions">
      <Stack>
        <ListStatusLine state={state} />
        {state.items.length > 0 ? (
          <ul className="ag-list">
            {state.items.map((item) => (
              <ListItem
                key={item.id}
                title={deviceName(t, item)}
                detail={
                  item.current
                    ? t('labels.thisDevice')
                    : t('labels.lastActive', {
                        date: formatDate(locale.code, item.lastActiveAt ?? item.createdAt),
                      })
                }
              >
                {item.current ? (
                  <span className="ag-badge">{t('labels.thisDevice')}</span>
                ) : (
                  <ConfirmButton
                    label={t('actions.signOutDevice')}
                    busy={state.pending === item.id}
                    disabled={state.pending !== null}
                    onConfirm={() => void flow.revoke(item.id)}
                  />
                )}
              </ListItem>
            ))}
          </ul>
        ) : null}
        {state.status === 'ready' && others === 0 ? (
          <p className={cx('hint')}>{t('labels.noSessions')}</p>
        ) : null}
        {others > 0 ? (
          <ConfirmButton
            label={t('actions.signOutOthers')}
            busy={state.pending === '*'}
            disabled={state.pending !== null}
            onConfirm={() => void flow.revokeOthers()}
          />
        ) : null}
      </Stack>
    </Card>
  )
}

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
export function LinkedAccounts(props: LinkedAccountsProps): ReactNode {
  const { client, t, callbackURL, features, navigate } = useAuthUI()
  const back = props.callbackURL ?? callbackURL
  const flow = useFlowInstance(() => linkedAccountsFlow(client, { callbackURL: back }), back)
  const state = useListState(flow)
  const providers = props.providers ?? features.providers
  const label = (id: string): string =>
    id === 'credential'
      ? t('labels.passwordMethod')
      : (providers.find((item) => item.id === id)?.label ?? id)
  const connect = async (id: string): Promise<void> => {
    const url = await flow.link(id)
    if (url) (props.navigate ?? navigate)(url)
  }
  const linked = new Set(state.items.map((item) => item.providerId))
  return (
    <Card title={t('titles.linkedAccounts')} step="accounts">
      <Stack>
        <ListStatusLine state={state} />
        {state.items.length > 0 ? (
          <ul className="ag-list">
            {state.items.map((item) => (
              <ListItem key={item.id} title={label(item.providerId)}>
                <ConfirmButton
                  label={t('actions.unlink')}
                  busy={state.pending === item.id}
                  disabled={state.pending !== null}
                  onConfirm={() => void flow.unlink(item)}
                />
              </ListItem>
            ))}
          </ul>
        ) : null}
        {providers
          .filter((item) => !linked.has(item.id))
          .map((item) => (
            <Button
              key={item.id}
              type="button"
              variant="secondary"
              busy={state.pending === item.id}
              disabled={state.pending !== null}
              onClick={() => void connect(item.id)}
            >
              {t('actions.link', { provider: item.label })}
            </Button>
          ))}
      </Stack>
    </Card>
  )
}
