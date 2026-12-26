import type { ListState } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { Text, View } from 'react-native'
import { useAuthUI } from './context'
import { Button, Messages, useStyles } from './primitives'

/**
 * A button for a step that can't be undone. The first press arms it and the label asks
 * for a second press, so one stray tap never signs out a device or removes a passkey.
 */
export function ConfirmButton(props: {
  readonly label: string
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly onConfirm: () => void
}): ReactNode {
  const { t } = useAuthUI()
  const [armed, setArmed] = useState(false)
  return (
    <Button
      variant={armed ? 'danger' : 'secondary'}
      busy={props.busy}
      disabled={props.disabled}
      onPress={() => {
        if (!armed) {
          setArmed(true)
          return
        }
        setArmed(false)
        props.onConfirm()
      }}
    >
      {armed ? t('actions.confirmAgain') : props.label}
    </Button>
  )
}

/** A list's messages and loading line, shared by the list screens. */
export function ListStatus<T>(props: { readonly state: ListState<T> }): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return (
    <>
      <Messages error={props.state.error} notice={props.state.notice} />
      {props.state.status === 'loading' && props.state.items.length === 0 ? (
        <Text role="status" style={s.hint}>
          {t('labels.loading')}
        </Text>
      ) : null}
    </>
  )
}

/** A list of rows, read out as a list. */
export function List(props: { readonly children?: ReactNode }): ReactNode {
  const s = useStyles()
  return (
    <View role="list" style={s.list}>
      {props.children}
    </View>
  )
}

/** One row of a list: text on one side, actions on the other. */
export function ListItem(props: {
  readonly title: string
  readonly lead?: ReactNode
  readonly detail?: string | null | undefined
  readonly badge?: string | null | undefined
  readonly children?: ReactNode
}): ReactNode {
  const s = useStyles()
  return (
    <View role="listitem" style={s.item}>
      <View style={s.inputRow}>
        {props.lead}
        <View style={s.itemText}>
          <Text style={s.label}>{props.title}</Text>
          {props.detail ? <Text style={s.hint}>{props.detail}</Text> : null}
          {props.badge ? <Text style={s.badge}>{props.badge}</Text> : null}
        </View>
      </View>
      {props.children ? <View style={s.row}>{props.children}</View> : null}
    </View>
  )
}

/** A line of help text, such as "No passkeys yet". */
export function Hint(props: { readonly children?: ReactNode }): ReactNode {
  const s = useStyles()
  return <Text style={s.hint}>{props.children}</Text>
}

/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

/** A role's display name, falling back to the role itself for custom roles. */
export function roleLabel(t: (key: string) => string, role: string): string {
  const key = `roles.${role}`
  const label = t(key)
  return label === key ? role : label
}
