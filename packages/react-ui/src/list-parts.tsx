import type { ListState } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from './context'
import { Button, Messages } from './primitives'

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
      type="button"
      variant={armed ? 'danger' : 'secondary'}
      busy={props.busy}
      disabled={props.disabled}
      onClick={() => {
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
export function ListStatusLine<T>(props: { readonly state: ListState<T> }): ReactNode {
  const { t, cx } = useAuthUI()
  return (
    <>
      <Messages error={props.state.error} notice={props.state.notice} />
      {props.state.status === 'loading' && props.state.items.length === 0 ? (
        <p className={cx('hint')} role="status">
          {t('labels.loading')}
        </p>
      ) : null}
    </>
  )
}

/** One row of a list: text on one side, actions on the other. */
export function ListItem(props: {
  readonly title: ReactNode
  readonly detail?: ReactNode
  readonly children?: ReactNode
}): ReactNode {
  const { cx } = useAuthUI()
  return (
    <li className="ag-item">
      <span className="ag-item-text">
        <span className={cx('label')}>{props.title}</span>
        {props.detail ? <span className={cx('hint')}>{props.detail}</span> : null}
      </span>
      {props.children ? <span className="ag-row">{props.children}</span> : null}
    </li>
  )
}

/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
