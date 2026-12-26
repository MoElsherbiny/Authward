import {
  type ApiKeyItem,
  apiKeysFlow,
  type CreateApiKeyFlow,
  createApiKeyFlow,
  KEY_LIFETIMES,
} from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { Text, View } from 'react-native'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, Hint, List, ListItem, ListStatus } from '../list-parts'
import { Choice, CopyButton } from '../org-parts'
import { Button, Card, Field, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState, useListState } from '../use-flow'

/** Shows a new secret once, with copy, until the user says they saved it. */
function SecretOnce(props: { readonly secret: string; readonly onDone: () => void }): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return (
    <View style={s.form} aria-label={t('titles.newKey')}>
      <Text style={s.heading}>{t('titles.newKey')}</Text>
      <Hint>{t('hints.newKey')}</Hint>
      <Text selectable style={s.secret}>
        {props.secret}
      </Text>
      <View style={s.row}>
        <CopyButton text={props.secret} />
        <Button onPress={props.onDone}>{t('actions.keySaved')}</Button>
      </View>
    </View>
  )
}

function CreateForm(props: {
  readonly flow: CreateApiKeyFlow
  readonly onCreated: () => void
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const state = useFlowState(props.flow)
  if (state.step === 'created' && state.data) {
    return <SecretOnce secret={state.data.key} onDone={() => props.flow.dismiss()} />
  }
  const lifetimes = KEY_LIFETIMES.map((days) => ({
    value: String(days),
    label: days === 0 ? t('labels.never') : t('labels.days', { count: days }),
  }))
  const submit = (): void => void props.flow.submit().then((done) => done && props.onCreated())
  return (
    <View style={s.form}>
      <Messages error={state.error} notice={null} />
      <Field
        label={t('labels.keyName')}
        kind="text"
        maxLength={64}
        value={state.values.name}
        error={state.fieldErrors.name}
        onChange={(value) => props.flow.setField('name', value)}
      />
      <Choice
        label={t('labels.expiresIn')}
        value={state.values.expiresInDays}
        options={lifetimes}
        onChange={(value) => props.flow.setField('expiresInDays', value)}
      />
      <Button busy={state.status === 'submitting'} onPress={submit}>
        {t('actions.createKey')}
      </Button>
    </View>
  )
}

/**
 * Lists the user's API keys by name and first characters, and creates, turns off, rotates
 * and deletes them. A full secret appears once, right after it is made, and is never kept.
 */
export function ApiKeys(): ReactNode {
  const { client, t, locale } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(() => apiKeysFlow(client))
  const create = useFlowInstance(() => createApiKeyFlow(client))
  const state = useListState(flow)
  const [rotated, setRotated] = useState<string | null>(null)
  const locked = state.pending !== null
  const detail = (item: ApiKeyItem): string =>
    [
      `${item.start}…`,
      item.enabled ? '' : t('labels.keyOff'),
      item.expiresAt
        ? t('labels.expires', { date: formatDate(locale.code, item.expiresAt) })
        : t('labels.never'),
      item.lastUsedAt
        ? t('labels.lastUsed', { date: formatDate(locale.code, item.lastUsedAt) })
        : t('labels.neverUsed'),
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <Card title={t('titles.apiKeys')} step="api-keys">
      <View style={s.form}>
        <ListStatus state={state} />
        {rotated ? <SecretOnce secret={rotated} onDone={() => setRotated(null)} /> : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <Hint>{t('labels.noKeys')}</Hint>
        ) : null}
        <List>
          {state.items.map((item) => (
            <ListItem key={item.id} title={item.name} detail={detail(item)}>
              <Button
                variant="secondary"
                busy={state.pending === item.id}
                disabled={locked}
                onPress={() => void flow.setEnabled(item.id, !item.enabled)}
              >
                {t(item.enabled ? 'actions.turnOff' : 'actions.turnOn')}
              </Button>
              <ConfirmButton
                label={t('actions.rotate')}
                disabled={locked}
                onConfirm={() => void flow.rotate(item.id).then((secret) => setRotated(secret))}
              />
              <ConfirmButton
                label={t('actions.delete')}
                disabled={locked}
                onConfirm={() => void flow.remove(item.id)}
              />
            </ListItem>
          ))}
        </List>
        <CreateForm flow={create} onCreated={() => void flow.load()} />
      </View>
    </Card>
  )
}
