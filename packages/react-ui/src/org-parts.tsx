import { initials, safeLogo } from '@authward/ui-core'
import { type ReactNode, useId, useState } from 'react'
import { useAuthUI } from './context'
import { Button } from './primitives'

/** One choice of a {@link Select}. */
export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** A labeled native select, so keyboards and screen readers get the platform's own control. */
export function Select(props: {
  readonly label: string
  readonly value: string
  readonly options: readonly SelectOption[]
  readonly onChange: (value: string) => void
  readonly disabled?: boolean | undefined
  readonly hideLabel?: boolean | undefined
}): ReactNode {
  const { cx } = useAuthUI()
  const id = useId()
  return (
    <div className={cx('field')}>
      <label className={props.hideLabel ? 'ag-sr-only' : cx('label')} htmlFor={id}>
        {props.label}
      </label>
      <select
        id={id}
        className={cx('input')}
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Copies a secret to the clipboard and says so. The text itself is never logged. */
export function CopyButton(props: { readonly text: string }): ReactNode {
  const { t } = useAuthUI()
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    const write = globalThis.navigator?.clipboard?.writeText(props.text)
    void write?.then(() => setCopied(true)).catch(() => setCopied(false))
  }
  return (
    <Button type="button" variant="secondary" onClick={copy}>
      {t(copied ? 'actions.copied' : 'actions.copy')}
    </Button>
  )
}

/** A round picture, or initials when there is no safe `https` picture. */
export function Avatar(props: {
  readonly name?: string | null | undefined
  readonly email?: string | null | undefined
  readonly image?: string | null | undefined
}): ReactNode {
  const src = safeLogo(props.image)
  return src ? (
    <img className="ag-avatar" src={src} alt="" referrerPolicy="no-referrer" />
  ) : (
    <span className="ag-avatar" aria-hidden="true">
      {initials(props.name, props.email)}
    </span>
  )
}

/** A role's display name, falling back to the role itself for custom roles. */
export function roleLabel(t: (key: string) => string, role: string): string {
  const key = `roles.${role}`
  const label = t(key)
  return label === key ? role : label
}
