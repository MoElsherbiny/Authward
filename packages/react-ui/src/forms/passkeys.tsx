import { type PasskeyItem, passkeysFlow, type RegisterPasskey } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import { ConfirmButton, ListItem, ListStatusLine } from '../list-parts'
import { Button, Card, Field, Form, Stack } from '../primitives'
import { useFlowInstance, useListState } from '../use-flow'

/** Settings for {@link Passkeys}. */
export interface PasskeysProps {
  /**
   * Runs the browser's passkey prompt, such as
   * `(options) => addPasskey(client, options)` from `@authward/passkey/client`.
   * Default: the provider's `passkey.register`. Without either, adding is turned off.
   */
  readonly register?: RegisterPasskey | undefined
}

function Row(props: {
  readonly item: PasskeyItem
  readonly busy: boolean
  readonly locked: boolean
  readonly onRename: (name: string) => Promise<boolean>
  readonly onRemove: () => void
}): ReactNode {
  const { t } = useAuthUI()
  const [draft, setDraft] = useState<string | null>(null)
  const title = props.item.name ?? t('titles.passkeys')
  const detail = t(props.item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly')
  if (draft !== null) {
    return (
      <li className="ag-item">
        <Form
          onSubmit={() => {
            void props.onRename(draft).then((done) => done && setDraft(null))
          }}
        >
          <Field
            label={t('labels.passkeyName')}
            value={draft}
            maxLength={100}
            onChange={setDraft}
          />
          <span className="ag-row">
            <Button busy={props.busy}>{t('actions.save')}</Button>
            <Button type="button" variant="secondary" onClick={() => setDraft(null)}>
              {t('actions.cancel')}
            </Button>
          </span>
        </Form>
      </li>
    )
  }
  return (
    <ListItem title={title} detail={detail}>
      <Button
        type="button"
        variant="secondary"
        disabled={props.locked}
        onClick={() => setDraft(props.item.name ?? '')}
      >
        {t('actions.rename')}
      </Button>
      <ConfirmButton
        label={t('actions.remove')}
        busy={props.busy}
        disabled={props.locked}
        onConfirm={props.onRemove}
      />
    </ListItem>
  )
}

/** Lists the user's passkeys and lets them add, rename and remove them. */
export function Passkeys(props: PasskeysProps): ReactNode {
  const { client, t, cx, passkey } = useAuthUI()
  const register = props.register ?? passkey.register
  const flow = useFlowInstance(() => passkeysFlow(client, { register }), register !== undefined)
  const state = useListState(flow)
  const [name, setName] = useState('')
  const locked = state.pending !== null
  return (
    <Card title={t('titles.passkeys')} subtitle={t('hints.passkeys')} step="passkeys">
      <Stack>
        <ListStatusLine state={state} />
        {state.items.length > 0 ? (
          <ul className="ag-list">
            {state.items.map((item) => (
              <Row
                key={item.id}
                item={item}
                busy={state.pending === item.id}
                locked={locked}
                onRename={(value) => flow.rename(item.id, value)}
                onRemove={() => void flow.remove(item.id)}
              />
            ))}
          </ul>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <p className={cx('hint')}>{t('labels.noPasskeys')}</p>
        ) : null}
        {register ? (
          <Form
            onSubmit={() => {
              void flow.add(name).then((done) => done && setName(''))
            }}
          >
            <Field
              label={t('labels.passkeyName')}
              name="passkey-name"
              maxLength={100}
              value={name}
              onChange={setName}
            />
            <Button busy={state.pending === '+'} disabled={locked}>
              {t('actions.addPasskey')}
            </Button>
          </Form>
        ) : null}
      </Stack>
    </Card>
  )
}
