import { type PasskeyItem, passkeysFlow, type RegisterPasskey } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { useAuthUI } from '../context'
import { ConfirmButton, Hint, List, ListItem, ListStatus } from '../list-parts'
import { Button, Card, Field, useStyles } from '../primitives'
import { useFlowInstance, useListState } from '../use-flow'

/** Settings for {@link Passkeys}. */
export interface PasskeysProps {
  /**
   * Runs the device's passkey prompt with your passkey module. Default: `addPasskey` of the
   * provider's `native`. Without either, adding is turned off.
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
  const s = useStyles()
  const [draft, setDraft] = useState<string | null>(null)
  const title = props.item.name ?? t('titles.passkeys')
  const detail = t(props.item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly')
  const save = (): void => {
    if (draft === null) return
    void props.onRename(draft).then((done) => done && setDraft(null))
  }
  if (draft !== null) {
    return (
      <View role="listitem" style={[s.item, s.form]}>
        <Field
          label={t('labels.passkeyName')}
          kind="text"
          value={draft}
          maxLength={100}
          onChange={setDraft}
          onSubmit={save}
        />
        <View style={s.row}>
          <Button busy={props.busy} onPress={save}>
            {t('actions.save')}
          </Button>
          <Button variant="secondary" onPress={() => setDraft(null)}>
            {t('actions.cancel')}
          </Button>
        </View>
      </View>
    )
  }
  return (
    <ListItem title={title} detail={detail}>
      <Button
        variant="secondary"
        disabled={props.locked}
        onPress={() => setDraft(props.item.name ?? '')}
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
  const { client, t, passkey } = useAuthUI()
  const s = useStyles()
  const { register = passkey.register } = props
  const flow = useFlowInstance(() => passkeysFlow(client, { register }), register !== undefined)
  const state = useListState(flow)
  const [name, setName] = useState('')
  const locked = state.pending !== null
  const add = (): void => void flow.add(name).then((done) => done && setName(''))
  return (
    <Card title={t('titles.passkeys')} subtitle={t('hints.passkeys')} step="passkeys">
      <View style={s.form}>
        <ListStatus state={state} />
        {state.items.length > 0 ? (
          <List>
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
          </List>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <Hint>{t('labels.noPasskeys')}</Hint>
        ) : null}
        {register ? (
          <View style={s.form}>
            <Field
              label={t('labels.passkeyName')}
              kind="text"
              maxLength={100}
              value={name}
              onChange={setName}
              onSubmit={add}
            />
            <Button busy={state.pending === '+'} disabled={locked} onPress={add}>
              {t('actions.addPasskey')}
            </Button>
          </View>
        ) : null}
      </View>
    </Card>
  )
}
