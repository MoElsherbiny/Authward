import {
  type ApiKeyItem,
  type AuthUIValue,
  apiKeysFlow,
  type CreateApiKeyFlow,
  createApiKeyFlow,
  KEY_LIFETIMES,
} from '@authward/ui-core'
import h from '@solidjs/h'
import {
  type Accessor,
  createMemo,
  createSignal,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, listItem, listStatusLine } from '../list-parts'
import { Messages } from '../messages'
import { CopyButton, Select } from '../org-parts'
import { Button, Card, Field, Form } from '../primitives'
import { useFlowState, useListState } from '../use-flow'

/** Shows a new secret once, with copy, until the user says they saved it. */
function secretOnce(ui: Accessor<AuthUIValue>, secret: string, onDone: () => void): unknown {
  const t = (key: string): string => ui().t(key)
  return h('section', { class: () => ui().cx('form'), 'aria-label': t('titles.newKey') }, [
    h('p', { class: () => ui().cx('label') }, t('titles.newKey')),
    h('p', { class: () => ui().cx('hint') }, t('hints.newKey')),
    h('code', { class: 'ag-secret' }, secret),
    h('span', { class: 'ag-row' }, [
      h(CopyButton, { text: secret }),
      h(Button, { type: 'button', onClick: (_event: unknown) => onDone() }, () =>
        t('actions.keySaved'),
      ),
    ]),
  ])
}

interface CreateFormProps {
  readonly flow: CreateApiKeyFlow
  readonly onCreated: (event?: unknown) => void
}

function CreateForm(props: CreateFormProps): SolidElement {
  const ui = useAuthUI()
  const { flow } = props
  const state = useFlowState(flow)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const secret = createMemo(() => (state().step === 'created' ? state().data?.key : undefined))
  const lifetimes = (): { value: string; label: string }[] =>
    KEY_LIFETIMES.map((days) => ({
      value: String(days),
      label: days === 0 ? t('labels.never') : t('labels.days', { count: days }),
    }))
  const submit = (): void => {
    void flow.submit().then((done) => done && props.onCreated(undefined))
  }
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => submit() }, [
      h(Messages, { error: () => state().error, notice: null }),
      h(Field, {
        label: () => t('labels.keyName'),
        name: 'api-key-name',
        autoComplete: 'off',
        maxLength: 64,
        value: () => state().values.name,
        error: () => state().fieldErrors.name,
        onChange: (value: string) => flow.setField('name', value),
      }),
      h(Select, {
        label: () => t('labels.expiresIn'),
        value: () => state().values.expiresInDays,
        options: lifetimes,
        onChange: (value: string) => flow.setField('expiresInDays', value),
      }),
      h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.createKey')),
    ])
  return (() => {
    const key = secret()
    return key ? secretOnce(ui, key, () => flow.dismiss()) : untrack(form)
  }) as unknown as SolidElement
}

function detail(t: AuthUIValue['t'], locale: string, item: ApiKeyItem): string {
  return [
    `${item.start}…`,
    item.enabled ? '' : t('labels.keyOff'),
    item.expiresAt
      ? t('labels.expires', { date: formatDate(locale, item.expiresAt) })
      : t('labels.never'),
    item.lastUsedAt
      ? t('labels.lastUsed', { date: formatDate(locale, item.lastUsedAt) })
      : t('labels.neverUsed'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Lists the user's API keys by name and first characters, and creates, turns off, rotates
 * and deletes them. A full secret appears once, right after it is made, and is never kept.
 */
export function ApiKeys(): SolidElement {
  const ui = useAuthUI()
  const { client } = untrack(ui)
  const flow = apiKeysFlow(client)
  const create = createApiKeyFlow(client)
  const state = useListState(flow)
  const [rotated, setRotated] = createSignal<string | null>(null)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const row = (item: ApiKeyItem): unknown => {
    const current = state()
    const locked = current.pending !== null
    return listItem(ui, item.name, detail(t, ui().locale.code, item), [
      h(
        Button,
        {
          type: 'button',
          variant: 'secondary',
          busy: current.pending === item.id,
          disabled: locked,
          onClick: (_event: unknown) => void flow.setEnabled(item.id, !item.enabled),
        },
        () => t(item.enabled ? 'actions.turnOff' : 'actions.turnOn'),
      ),
      h(ConfirmButton, {
        label: t('actions.rotate'),
        disabled: locked,
        onConfirm: (_event: unknown) => void flow.rotate(item.id).then(setRotated),
      }),
      h(ConfirmButton, {
        label: t('actions.delete'),
        disabled: locked,
        onConfirm: (_event: unknown) => void flow.remove(item.id),
      }),
    ])
  }
  return h(Card, { title: () => t('titles.apiKeys'), step: 'api-keys' }, () =>
    h('div', { class: () => ui().cx('form') }, [
      listStatusLine(ui, state),
      () => {
        const secret = rotated()
        return secret ? secretOnce(ui, secret, () => setRotated(null)) : null
      },
      () =>
        state().status === 'ready' && state().items.length === 0
          ? h('p', { class: () => ui().cx('hint') }, t('labels.noKeys'))
          : null,
      h('ul', { class: 'ag-list' }, () => state().items.map(row)),
      h(CreateForm, { flow: create, onCreated: (_event: unknown) => void flow.load() }),
    ]),
  ) as unknown as SolidElement
}
