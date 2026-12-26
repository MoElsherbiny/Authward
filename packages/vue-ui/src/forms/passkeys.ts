import { type PasskeyItem, passkeysFlow, type RegisterPasskey } from '@authward/ui-core'
import { type DefineSetupFnComponent, defineComponent, h, ref } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { ConfirmButton, listItem, listStatusLine } from '../list-parts'
import { Button, Card, Field, Form } from '../primitives'
import { useListState } from '../use-flow'

/** Settings for {@link Passkeys}. */
export interface PasskeysProps {
  /**
   * Runs the browser's passkey prompt, such as
   * `(options) => addPasskey(client, options)` from `@authward/passkey/client`.
   * Default: the provider's `passkey.register`. Without either, adding is turned off.
   */
  readonly register?: RegisterPasskey | undefined
}

interface RowProps {
  readonly item: PasskeyItem
  readonly busy: boolean
  readonly locked: boolean
  readonly onRename: (name: string) => Promise<boolean>
  readonly onRemove: () => void
}

const Row: DefineSetupFnComponent<RowProps> = defineComponent(
  (props: RowProps) => {
    const ui = useAuthUI()
    const draft = ref<string | null>(null)
    const save = (): void => {
      void props.onRename(draft.value ?? '').then((done) => {
        if (done) draft.value = null
      })
    }
    return () => {
      const { t } = ui.value
      const { item } = props
      if (draft.value !== null) {
        return h('li', { class: 'ag-item' }, [
          h(Form, { onSubmit: save }, () => [
            h(Field, {
              label: t('labels.passkeyName'),
              value: draft.value ?? '',
              maxLength: 100,
              onChange: (value: string) => {
                draft.value = value
              },
            }),
            h('span', { class: 'ag-row' }, [
              h(Button, { busy: props.busy }, () => t('actions.save')),
              h(
                Button,
                {
                  type: 'button',
                  variant: 'secondary',
                  onClick: () => {
                    draft.value = null
                  },
                },
                () => t('actions.cancel'),
              ),
            ]),
          ]),
        ])
      }
      return listItem(
        ui.value,
        item.id,
        item.name ?? t('titles.passkeys'),
        t(item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly'),
        [
          h(
            Button,
            {
              type: 'button',
              variant: 'secondary',
              disabled: props.locked,
              onClick: () => {
                draft.value = item.name ?? ''
              },
            },
            () => t('actions.rename'),
          ),
          h(ConfirmButton, {
            label: t('actions.remove'),
            busy: props.busy,
            disabled: props.locked,
            onConfirm: props.onRemove,
          }),
        ],
      )
    }
  },
  { name: 'AgPasskeyRow', props: ['item', 'busy', 'locked', 'onRename', 'onRemove'] },
)

/** Lists the user's passkeys and lets them add, rename and remove them. */
export const Passkeys: DefineSetupFnComponent<PasskeysProps> = defineScreen<PasskeysProps>(
  (props) => {
    const ui = useAuthUI()
    const register = props.register ?? ui.value.passkey.register
    const flow = passkeysFlow(ui.value.client, { register })
    const state = useListState(flow)
    const name = ref('')
    const add = (): void => {
      void flow.add(name.value).then((done) => {
        if (done) name.value = ''
      })
    }
    return () => {
      const { t } = ui.value
      const current = state.value
      const locked = current.pending !== null
      return h(
        Card,
        { title: t('titles.passkeys'), subtitle: t('hints.passkeys'), step: 'passkeys' },
        () =>
          h('div', { class: ui.value.cx('form') }, [
            ...listStatusLine(ui.value, current),
            current.items.length > 0
              ? h(
                  'ul',
                  { class: 'ag-list' },
                  current.items.map((item) =>
                    h(Row, {
                      key: item.id,
                      item,
                      busy: current.pending === item.id,
                      locked,
                      onRename: (value: string) => flow.rename(item.id, value),
                      onRemove: () => void flow.remove(item.id),
                    }),
                  ),
                )
              : null,
            current.status === 'ready' && current.items.length === 0
              ? h('p', { class: ui.value.cx('hint') }, t('labels.noPasskeys'))
              : null,
            register
              ? h(Form, { onSubmit: add }, () => [
                  h(Field, {
                    label: t('labels.passkeyName'),
                    name: 'passkey-name',
                    maxLength: 100,
                    value: name.value,
                    onChange: (value: string) => {
                      name.value = value
                    },
                  }),
                  h(Button, { busy: current.pending === '+', disabled: locked }, () =>
                    t('actions.addPasskey'),
                  ),
                ])
              : null,
          ]),
      )
    }
  },
  {
    name: 'PasskeyList',
    props: ['register'],
    settings: (props, ui) => [(props.register ?? ui.passkey.register) !== undefined],
  },
)
