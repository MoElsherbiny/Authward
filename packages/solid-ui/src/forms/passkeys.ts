import { type PasskeyItem, passkeysFlow, type RegisterPasskey } from '@authward/ui-core'
import h from '@solidjs/h'
import { createSignal, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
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
  readonly onRemove: (event?: unknown) => void
}

function Row(props: RowProps): SolidElement {
  const ui = useAuthUI()
  const [draft, setDraft] = createSignal<string | null>(null)
  const t = (key: string): string => ui().t(key)
  const save = (): void => {
    void props.onRename(draft() ?? '').then((done) => {
      if (done) setDraft(null)
    })
  }
  const editor = (): unknown =>
    h('li', { class: 'ag-item' }, [
      h(Form, { onSubmit: (_event: unknown) => save() }, [
        h(Field, {
          label: () => t('labels.passkeyName'),
          value: () => draft() ?? '',
          maxLength: 100,
          onChange: (value: string) => setDraft(value),
        }),
        h('span', { class: 'ag-row' }, [
          h(Button, { busy: () => props.busy }, () => t('actions.save')),
          h(
            Button,
            { type: 'button', variant: 'secondary', onClick: (_event: unknown) => setDraft(null) },
            () => t('actions.cancel'),
          ),
        ]),
      ]),
    ])
  const view = (): unknown => {
    const { item } = props
    return listItem(
      ui,
      item.name ?? t('titles.passkeys'),
      t(item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly'),
      [
        h(
          Button,
          {
            type: 'button',
            variant: 'secondary',
            disabled: props.locked,
            onClick: (_event: unknown) => setDraft(item.name ?? ''),
          },
          () => t('actions.rename'),
        ),
        h(ConfirmButton, {
          label: t('actions.remove'),
          busy: props.busy,
          disabled: props.locked,
          onConfirm: (_event: unknown) => props.onRemove(undefined),
        }),
      ],
    )
  }
  return (() => (draft() === null ? view() : editor())) as unknown as SolidElement
}

function PasskeysScreen(props: PasskeysProps): SolidElement {
  const ui = useAuthUI()
  const { client, passkey } = untrack(ui)
  const register = props.register ?? passkey.register
  const flow = passkeysFlow(client, { register })
  const state = useListState(flow)
  const [name, setName] = createSignal('')
  const t = (key: string): string => ui().t(key)
  const add = (): void => {
    void flow.add(name()).then((done) => {
      if (done) setName('')
    })
  }
  const locked = (): boolean => state().pending !== null
  const addForm = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => add() }, [
      h(Field, {
        label: () => t('labels.passkeyName'),
        name: 'passkey-name',
        maxLength: 100,
        value: () => name(),
        onChange: (value: string) => setName(value),
      }),
      h(Button, { busy: () => state().pending === '+', disabled: locked }, () =>
        t('actions.addPasskey'),
      ),
    ])
  return h(
    Card,
    { title: () => t('titles.passkeys'), subtitle: () => t('hints.passkeys'), step: 'passkeys' },
    () =>
      h('div', { class: () => ui().cx('form') }, [
        listStatusLine(ui, state),
        () => {
          const current = state()
          if (current.items.length === 0) {
            return current.status === 'ready'
              ? h('p', { class: () => ui().cx('hint') }, t('labels.noPasskeys'))
              : null
          }
          return h(
            'ul',
            { class: 'ag-list' },
            current.items.map((item) =>
              h(Row, {
                item,
                busy: current.pending === item.id,
                locked: current.pending !== null,
                onRename: (value: string) => flow.rename(item.id, value),
                onRemove: (_event: unknown) => void flow.remove(item.id),
              }),
            ),
          )
        },
        register ? addForm() : null,
      ]),
  ) as unknown as SolidElement
}

/** Lists the user's passkeys and lets them add, rename and remove them. */
export const Passkeys: (props: PasskeysProps) => SolidElement = keyed(
  PasskeysScreen,
  (props, ui) => [(props.register ?? ui.passkey.register) !== undefined],
)
