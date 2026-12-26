import {
  errorText,
  type FlowError,
  type MessageKey,
  retryText,
  safeLinkHref,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from './context'

/** Shows the flow's error (announced at once) or notice (announced politely). */
export function Messages(props: {
  readonly error: FlowError | null
  readonly notice: MessageKey | null
  readonly values?: Readonly<Record<string, string | number>> | undefined
}): ReactNode {
  const { t, cx } = useAuthUI()
  const wait = retryText(t, props.error)
  return (
    <>
      <div role="alert">
        {props.error ? (
          <p className={cx('alert')} data-tone="error">
            {errorText(t, props.error, props.values)}
          </p>
        ) : null}
      </div>
      {wait ? (
        // Outside the alert, so a screen reader isn't told about every second.
        <p className={cx('hint')} aria-hidden="true">
          {wait}
        </p>
      ) : null}
      <div role="status">
        {props.notice ? (
          <p className={cx('alert')} data-tone="success">
            {t(props.notice, props.values)}
          </p>
        ) : null}
      </div>
    </>
  )
}

/** A password strength bar with a text label for screen readers and everyone else. */
export function StrengthMeter(props: {
  readonly score: number
  readonly label: string
}): ReactNode {
  const { t, cx } = useAuthUI()
  return (
    <div className={cx('field')}>
      <div className="ag-meter" aria-hidden="true">
        <span style={{ inlineSize: `${(props.score / 4) * 100}%` }} />
      </div>
      <p className={cx('hint')} aria-live="polite">
        {t('labels.passwordStrength')}: {t(props.label)}
      </p>
    </div>
  )
}

/** A link to another screen, shown only when the app gave a safe address (no `javascript:`). */
export function NavLink(props: {
  readonly href: string | undefined
  readonly label: string
}): ReactNode {
  const { cx } = useAuthUI()
  const href = safeLinkHref(props.href)
  return href ? (
    <a className={cx('link')} href={href}>
      {props.label}
    </a>
  ) : null
}
