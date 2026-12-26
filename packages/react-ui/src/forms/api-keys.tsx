import {
  type ApiKeyItem,
  apiKeysFlow,
  type CreateApiKeyFlow,
  createApiKeyFlow,
  KEY_LIFETIMES,
} from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, ListItem, ListStatusLine } from '../list-parts'
import { CopyButton, Select } from '../org-parts'
import { Button, Card, Field, Form, Messages } from '../primitives'
import { useFlowInstance, useFlowState, useListState } from '../use-flow'

/** Shows a new secret once, with copy, until the user says they saved it. */
function SecretOnce(props: { readonly secret: string; readonly onDone: () => void }): ReactNode {
  const { t, cx } = useAuthUI()
  return (
    <section className={cx('form')} aria-label={t('titles.newKey')}>
      <p className={cx('label')}>{t('titles.newKey')}</p>
      <p className={cx('hint')}>{t('hints.newKey')}</p>
      <code className="ag-secret">{props.secret}</code>
      <span className="ag-row">
        <CopyButton text={props.secret} />
        <Button type="button" onClick={props.onDone}>
          {t('actions.keySaved')}
        </Button>
      </span>
    </section>
  )
}

function CreateForm(props: {
  readonly flow: CreateApiKeyFlow
  readonly onCreated: () => void
}): ReactNode {
  const { t } = useAuthUI()
  const state = useFlowState(props.flow)
  if (state.step === 'created' && state.data) {
    return <SecretOnce secret={state.data.key} onDone={() => props.flow.dismiss()} />
  }
  const lifetimes = KEY_LIFETIMES.map((days) => ({
    value: String(days),
    label: days === 0 ? t('labels.never') : t('labels.days', { count: days }),
  }))
  return (
    <Form onSubmit={() => void props.flow.submit().then((done) => done && props.onCreated())}>
      <Messages error={state.error} notice={null} />
      <Field
        label={t('labels.keyName')}
        name="api-key-name"
        autoComplete="off"
        maxLength={64}
        value={state.values.name}
        error={state.fieldErrors.name}
        onChange={(value) => props.flow.setField('name', value)}
      />
      <Select
        label={t('labels.expiresIn')}
        value={state.values.expiresInDays}
        options={lifetimes}
        onChange={(value) => props.flow.setField('expiresInDays', value)}
      />
      <Button busy={state.status === 'submitting'}>{t('actions.createKey')}</Button>
    </Form>
  )
}

/**
 * Lists the user's API keys by name and first characters, and creates, turns off, rotates
 * and deletes them. A full secret appears once, right after it is made, and is never kept.
 */
export function ApiKeys(): ReactNode {
  const { client, t, locale, cx } = useAuthUI()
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
      <div className={cx('form')}>
        <ListStatusLine state={state} />
        {rotated ? <SecretOnce secret={rotated} onDone={() => setRotated(null)} /> : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <p className={cx('hint')}>{t('labels.noKeys')}</p>
        ) : null}
        <ul className="ag-list">
          {state.items.map((item) => (
            <ListItem key={item.id} title={item.name} detail={detail(item)}>
              <Button
                type="button"
                variant="secondary"
                busy={state.pending === item.id}
                disabled={locked}
                onClick={() => void flow.setEnabled(item.id, !item.enabled)}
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
        </ul>
        <CreateForm flow={create} onCreated={() => void flow.load()} />
      </div>
    </Card>
  )
}
