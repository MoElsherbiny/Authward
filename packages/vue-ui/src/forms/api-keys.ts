import {
  type ApiKeyItem,
  type AuthUIValue,
  apiKeysFlow,
  type CreateApiKeyFlow,
  createApiKeyFlow,
  KEY_LIFETIMES,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, defineComponent, h, ref, type VNode } from 'vue'
import { useAuthUI } from '../context'
import { ConfirmButton, formatDate, listItem, listStatusLine } from '../list-parts'
import { Messages } from '../messages'
import { CopyButton, Select } from '../org-parts'
import { Button, Card, Field, Form } from '../primitives'
import { useFlowState, useListState } from '../use-flow'

/** Shows a new secret once, with copy, until the user says they saved it. */
function secretOnce(ui: AuthUIValue, secret: string, onDone: () => void): VNode {
  const { t } = ui
  return h('section', { class: ui.cx('form'), 'aria-label': t('titles.newKey') }, [
    h('p', { class: ui.cx('label') }, t('titles.newKey')),
    h('p', { class: ui.cx('hint') }, t('hints.newKey')),
    h('code', { class: 'ag-secret' }, secret),
    h('span', { class: 'ag-row' }, [
      h(CopyButton, { text: secret }),
      h(Button, { type: 'button', onClick: onDone }, () => t('actions.keySaved')),
    ]),
  ])
}

interface CreateFormProps {
  readonly flow: CreateApiKeyFlow
  readonly onCreated: () => void
}

const CreateForm: DefineSetupFnComponent<CreateFormProps> = defineComponent(
  (props: CreateFormProps) => {
    const ui = useAuthUI()
    const state = useFlowState(props.flow)
    return () => {
      const { t } = ui.value
      const { flow } = props
      const current = state.value
      if (current.step === 'created' && current.data) {
        return secretOnce(ui.value, current.data.key, () => flow.dismiss())
      }
      const lifetimes = KEY_LIFETIMES.map((days) => ({
        value: String(days),
        label: days === 0 ? t('labels.never') : t('labels.days', { count: days }),
      }))
      const submit = (): void => {
        void flow.submit().then((done) => done && props.onCreated())
      }
      return h(Form, { onSubmit: submit }, () => [
        h(Messages, { error: current.error, notice: null }),
        h(Field, {
          label: t('labels.keyName'),
          name: 'api-key-name',
          autoComplete: 'off',
          maxLength: 64,
          value: current.values.name,
          error: current.fieldErrors.name,
          onChange: (value: string) => flow.setField('name', value),
        }),
        h(Select, {
          label: t('labels.expiresIn'),
          value: current.values.expiresInDays,
          options: lifetimes,
          onChange: (value: string) => flow.setField('expiresInDays', value),
        }),
        h(Button, { busy: current.status === 'submitting' }, () => t('actions.createKey')),
      ])
    }
  },
  { name: 'AgCreateApiKey', props: ['flow', 'onCreated'] },
)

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
export const ApiKeys: DefineSetupFnComponent<Record<never, never>> = defineComponent(
  () => {
    const ui = useAuthUI()
    const flow = apiKeysFlow(ui.value.client)
    const create = createApiKeyFlow(ui.value.client)
    const state = useListState(flow)
    const rotated = ref<string | null>(null)
    return () => {
      const { t, locale } = ui.value
      const current = state.value
      const locked = current.pending !== null
      const row = (item: ApiKeyItem) =>
        listItem(ui.value, item.id, item.name, detail(t, locale.code, item), [
          h(
            Button,
            {
              type: 'button',
              variant: 'secondary',
              busy: current.pending === item.id,
              disabled: locked,
              onClick: () => void flow.setEnabled(item.id, !item.enabled),
            },
            () => t(item.enabled ? 'actions.turnOff' : 'actions.turnOn'),
          ),
          h(ConfirmButton, {
            label: t('actions.rotate'),
            disabled: locked,
            onConfirm: () =>
              void flow.rotate(item.id).then((secret) => {
                rotated.value = secret
              }),
          }),
          h(ConfirmButton, {
            label: t('actions.delete'),
            disabled: locked,
            onConfirm: () => void flow.remove(item.id),
          }),
        ])
      return h(Card, { title: t('titles.apiKeys'), step: 'api-keys' }, () =>
        h('div', { class: ui.value.cx('form') }, [
          ...listStatusLine(ui.value, current),
          rotated.value
            ? secretOnce(ui.value, rotated.value, () => {
                rotated.value = null
              })
            : null,
          current.status === 'ready' && current.items.length === 0
            ? h('p', { class: ui.value.cx('hint') }, t('labels.noKeys'))
            : null,
          h('ul', { class: 'ag-list' }, current.items.map(row)),
          h(CreateForm, { flow: create, onCreated: () => void flow.load() }),
        ]),
      )
    }
  },
  { name: 'ApiKeys' },
)
