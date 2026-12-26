import { type ReactNode, useEffect, useId, useRef } from 'react'
import { useAuthUI } from './context'

/** A screen's frame: heading, optional subtitle, content. The heading takes focus on step change. */
export function Card(props: {
  readonly title: string
  readonly subtitle?: string | undefined
  readonly step?: string | undefined
  readonly children?: ReactNode
}): ReactNode {
  const { cx, logo } = useAuthUI()
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  const titleId = useId()
  // biome-ignore lint/correctness/useExhaustiveDependencies: the step is the trigger, on purpose
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    heading.current?.focus()
  }, [props.step])
  return (
    <section className={cx('card')} aria-labelledby={titleId} data-step={props.step}>
      {logo ? <img className={cx('logo')} src={logo.src} alt={logo.alt} /> : null}
      <h2 className={cx('title')} id={titleId} ref={heading} tabIndex={-1}>
        {props.title}
      </h2>
      {props.subtitle ? <p className={cx('subtitle')}>{props.subtitle}</p> : null}
      {props.children}
    </section>
  )
}

/** A form that never reloads the page and never lets the browser's own popups take over. */
export function Form(props: {
  readonly onSubmit: () => void
  readonly children?: ReactNode
}): ReactNode {
  const { cx } = useAuthUI()
  return (
    <form
      className={cx('form')}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        props.onSubmit()
      }}
    >
      {props.children}
    </form>
  )
}

/** The same column a form uses, for parts that send nothing by themselves. */
export function Stack(props: { readonly children?: ReactNode }): ReactNode {
  const { cx } = useAuthUI()
  return <div className={cx('form')}>{props.children}</div>
}

/** A button that shows progress and can't be pressed twice while busy. */
export function Button(props: {
  readonly children?: ReactNode
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly variant?: 'primary' | 'secondary' | 'danger' | undefined
  readonly type?: 'submit' | 'button' | undefined
  readonly onClick?: (() => void) | undefined
}): ReactNode {
  const { cx } = useAuthUI()
  return (
    <button
      type={props.type ?? 'submit'}
      className={cx('button')}
      data-variant={props.variant ?? 'primary'}
      disabled={props.busy || props.disabled}
      aria-busy={props.busy || undefined}
      onClick={props.onClick}
    >
      {props.busy ? <span className="ag-spinner" aria-hidden="true" /> : null}
      {props.children}
    </button>
  )
}

/** A button that reads like a link, for a step back or another way. */
export function LinkButton(props: {
  readonly label: string
  readonly onClick: () => void
}): ReactNode {
  const { cx } = useAuthUI()
  return (
    <button type="button" className={cx('link')} onClick={props.onClick}>
      {props.label}
    </button>
  )
}

/** "Send again", which waits with a countdown between sends. */
export function ResendButton(props: {
  /** Seconds to wait, from the flow's state. */
  readonly resendIn: number
  readonly busy?: boolean | undefined
  readonly onSend: () => void
  /** The wording when it can be pressed. Default "Send again". */
  readonly label?: string | undefined
}): ReactNode {
  const { t } = useAuthUI()
  const waiting = props.resendIn > 0
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={waiting || props.busy}
      onClick={props.onSend}
    >
      {waiting
        ? t('actions.resendIn', { seconds: props.resendIn })
        : (props.label ?? t('actions.resend'))}
    </Button>
  )
}

export { Field, type FieldProps, PasswordField } from './fields'
export { Messages, NavLink, StrengthMeter } from './messages'
