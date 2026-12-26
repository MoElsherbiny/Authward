import { type MessageKey, passwordIcons } from '@authward/ui-core'
import { type ReactNode, useId, useState } from 'react'
import { useAuthUI } from './context'

/** Settings for {@link Field}. */
export interface FieldProps {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly error?: MessageKey | undefined
  readonly errorValues?: Readonly<Record<string, string | number>> | undefined
  readonly hint?: string | undefined
  readonly type?: 'text' | 'email' | 'password' | 'tel' | undefined
  readonly autoComplete?: string | undefined
  readonly inputMode?: 'text' | 'email' | 'numeric' | 'tel' | undefined
  readonly name?: string | undefined
  readonly autoFocus?: boolean | undefined
  readonly code?: boolean | undefined
  readonly maxLength?: number | undefined
  readonly action?: ReactNode
}

/** A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`. */
export function Field(props: FieldProps): ReactNode {
  const { t, cx } = useAuthUI()
  const id = useId()
  const describedBy = [props.error ? `${id}-error` : '', props.hint ? `${id}-hint` : '']
    .filter(Boolean)
    .join(' ')
  return (
    <div className={cx('field')}>
      <label className={cx('label')} htmlFor={id}>
        {props.label}
      </label>
      <div className="ag-input-row">
        <input
          id={id}
          className={props.code ? `${cx('input')} ag-code` : cx('input')}
          name={props.name}
          type={props.type ?? 'text'}
          value={props.value}
          autoComplete={props.autoComplete}
          inputMode={props.inputMode}
          maxLength={props.maxLength}
          // biome-ignore lint/a11y/noAutofocus: only the first field of a new step, by request
          autoFocus={props.autoFocus}
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={props.error ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => props.onChange(event.target.value)}
        />
        {props.action}
      </div>
      {props.hint ? (
        <p className={cx('hint')} id={`${id}-hint`}>
          {props.hint}
        </p>
      ) : null}
      {props.error ? (
        <p className={cx('error')} id={`${id}-error`}>
          {t(props.error, props.errorValues)}
        </p>
      ) : null}
    </div>
  )
}

/** The eye icon on the password toggle, hidden from screen readers (the button has a name). */
function EyeIcon(props: { readonly shown: boolean }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {(props.shown ? passwordIcons.hide : passwordIcons.show).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

/** A password input with an eye button inside it that shows and hides what was typed. */
export function PasswordField(props: Omit<FieldProps, 'type' | 'action'>): ReactNode {
  const { t } = useAuthUI()
  const [shown, setShown] = useState(false)
  const label = t(shown ? 'actions.hidePassword' : 'actions.showPassword')
  const toggle = (
    <button
      type="button"
      className="ag-input-action"
      aria-pressed={shown}
      title={label}
      onClick={() => setShown((value) => !value)}
    >
      <EyeIcon shown={shown} />
      <span className="ag-sr-only">{label}</span>
    </button>
  )
  return <Field {...props} type={shown ? 'text' : 'password'} action={toggle} />
}
