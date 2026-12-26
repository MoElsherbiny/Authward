import {
  linkedAccountsFlow,
  type ProviderOption,
  type SessionItem,
  sessionsFlow,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, Hint, List, ListItem, ListStatus } from '../list-parts'
import { Button, Card, useStyles } from '../primitives'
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
  const { client, t, locale } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(
    () => sessionsFlow(client, { currentSessionId: props.currentSessionId }),
    props.currentSessionId,
  )
  const state = useListState(flow)
  const others = state.items.filter((item) => !item.current).length
  const lastActive = (item: SessionItem): string =>
    t('labels.lastActive', { date: formatDate(locale.code, item.lastActiveAt ?? item.createdAt) })
  return (
    <Card title={t('titles.sessions')} step="sessions">
      <View style={s.form}>
        <ListStatus state={state} />
        {state.items.length > 0 ? (
          <List>
            {state.items.map((item) => (
              <ListItem
                key={item.id}
                title={deviceName(t, item)}
                detail={item.current ? null : lastActive(item)}
                badge={item.current ? t('labels.thisDevice') : null}
              >
                {item.current ? null : (
                  <ConfirmButton
                    label={t('actions.signOutDevice')}
                    busy={state.pending === item.id}
                    disabled={state.pending !== null}
                    onConfirm={() => void flow.revoke(item.id)}
                  />
                )}
              </ListItem>
            ))}
          </List>
        ) : null}
        {state.status === 'ready' && others === 0 ? <Hint>{t('labels.noSessions')}</Hint> : null}
        {others > 0 ? (
          <ConfirmButton
            label={t('actions.signOutOthers')}
            busy={state.pending === '*'}
            disabled={state.pending !== null}
            onConfirm={() => void flow.revokeOthers()}
          />
        ) : null}
      </View>
    </Card>
  )
}

/** Settings for {@link LinkedAccounts}. */
export interface LinkedAccountsProps {
  /** Providers people can connect. Default: the ones the server has on. */
  readonly providers?: readonly ProviderOption[] | undefined
  /** Where the provider sends people back, such as your app's deep link. */
  readonly callbackURL?: string | undefined
  /**
   * Opens the provider's page yourself, instead of `linkSocial` of the provider's `native`.
   * Only `https` addresses arrive here. Without either, connecting is turned off.
   */
  readonly openURL?: ((url: string) => void) | undefined
}

/**
 * Lists the ways to sign in: password and connected providers. The last one can't be
 * removed, so nobody locks themselves out.
 */
export function LinkedAccounts(props: LinkedAccountsProps): ReactNode {
  const { client, t, native, linkable, features, ...ui } = useAuthUI()
  const s = useStyles()
  const { callbackURL = ui.callbackURL, openURL } = props
  const linkSocial = openURL ? undefined : native.linkSocial
  const flow = useFlowInstance(
    () => linkedAccountsFlow(client, { callbackURL, linkSocial }),
    callbackURL,
    linkSocial !== undefined,
  )
  const state = useListState(flow)
  // Without a way to open the provider's page and come back, there is nothing to offer.
  const canLink = linkSocial !== undefined || openURL !== undefined
  const providers = canLink ? (props.providers ?? linkable) : []
  const named = props.providers ?? features.providers
  const label = (id: string): string =>
    id === 'credential'
      ? t('labels.passwordMethod')
      : (named.find((item) => item.id === id)?.label ?? id)
  const connect = async (id: string): Promise<void> => {
    const url = await flow.link(id)
    if (url) openURL?.(url)
  }
  const linked = new Set(state.items.map((item) => item.providerId))
  return (
    <Card title={t('titles.linkedAccounts')} step="accounts">
      <View style={s.form}>
        <ListStatus state={state} />
        {state.items.length > 0 ? (
          <List>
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
          </List>
        ) : null}
        {providers
          .filter((item) => !linked.has(item.id))
          .map((item) => (
            <Button
              key={item.id}
              variant="secondary"
              busy={state.pending === item.id}
              disabled={state.pending !== null}
              onPress={() => void connect(item.id)}
            >
              {t('actions.link', { provider: item.label })}
            </Button>
          ))}
      </View>
    </Card>
  )
}
