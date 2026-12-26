import type { AuthUIValue } from '@authward/ui-core'
import h from '@solidjs/h'
import { type Accessor, createEffect, createUniqueId, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'

/** Settings for {@link Card}. */
export interface CardProps {
  readonly title: string
  readonly subtitle?: string | undefined
  readonly step?: string | undefined
  readonly children?: SolidElement | undefined
}

/**
 * A screen's frame: heading, optional subtitle, content. When the step changes the heading
 * takes focus, unless focus already moved inside the card (such as to a code field).
 */
export function Card(props: CardProps): SolidElement {
  const ui = useAuthUI()
  let section: HTMLElement | undefined
  let heading: HTMLHeadingElement | undefined
  const titleId = createUniqueId()
  createEffect(
    () => props.step,
    (step, previous) => {
      if (previous === undefined || step === previous) return
      if (!section?.contains(document.activeElement)) heading?.focus()
    },
  )
  return h(
    'section',
    {
      ref: (el: HTMLElement) => {
        section = el
      },
      class: () => ui().cx('card'),
      'aria-labelledby': titleId,
      'data-step': () => props.step,
    },
    () => {
      const { logo, cx } = ui()
      return logo ? h('img', { class: cx('logo'), src: logo.src, alt: logo.alt }) : null
    },
    h(
      'h2',
      {
        class: () => ui().cx('title'),
        id: titleId,
        tabindex: '-1',
        ref: (el: HTMLHeadingElement) => {
          heading = el
        },
      },
      () => props.title,
    ),
    () => (props.subtitle ? h('p', { class: ui().cx('subtitle') }, props.subtitle) : null),
    () => props.children,
  ) as unknown as SolidElement
}

/** Settings for {@link Form}. Give `onSubmit` an argument when you call it through `h`. */
export interface FormProps {
  readonly onSubmit: (event?: unknown) => void
  readonly children?: SolidElement | undefined
}

/** A form that never reloads the page and never lets the browser's own popups take over. */
export function Form(props: FormProps): SolidElement {
  const ui = useAuthUI()
  return h(
    'form',
    {
      class: () => ui().cx('form'),
      novalidate: true,
      onSubmit: (event: Event) => {
        event.preventDefault()
        props.onSubmit(event)
      },
    },
    () => props.children,
  ) as unknown as SolidElement
}

/** Settings for {@link Button}. Give `onClick` an argument when you call it through `h`. */
export interface ButtonProps {
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly variant?: 'primary' | 'secondary' | 'danger' | undefined
  readonly type?: 'submit' | 'button' | undefined
  readonly onClick?: ((event?: unknown) => void) | undefined
  readonly children?: SolidElement | undefined
}

/** A button that shows progress and can't be pressed twice while busy. */
export function Button(props: ButtonProps): SolidElement {
  const ui = useAuthUI()
  return h(
    'button',
    {
      type: () => props.type ?? 'submit',
      class: () => ui().cx('button'),
      'data-variant': () => props.variant ?? 'primary',
      disabled: () => Boolean(props.busy || props.disabled),
      'aria-busy': () => (props.busy ? 'true' : undefined),
      onClick: (event: Event) => props.onClick?.(event),
    },
    () => (props.busy ? h('span', { class: 'ag-spinner', 'aria-hidden': 'true' }) : null),
    () => props.children,
  ) as unknown as SolidElement
}

/** The same column a form uses, for parts that send nothing by themselves. */
export function Stack(props: { readonly children?: SolidElement | undefined }): SolidElement {
  const ui = useAuthUI()
  return h('div', { class: () => ui().cx('form') }, () => props.children) as unknown as SolidElement
}

/** A button that reads like a link. Through `h`, give `onClick` an argument. */
export function LinkButton(props: {
  readonly label: string
  readonly onClick: (event?: unknown) => void
}): SolidElement {
  const ui = useAuthUI()
  return h(
    'button',
    {
      type: 'button',
      class: () => ui().cx('link'),
      onClick: (event: Event) => props.onClick(event),
    },
    () => props.label,
  ) as unknown as SolidElement
}

/** Settings for {@link ResendButton}. Through `h`, give `onSend` an argument. */
export interface ResendButtonProps {
  /** Seconds to wait, from the flow's state. */
  readonly resendIn: number
  readonly busy?: boolean | undefined
  readonly onSend: (event?: unknown) => void
  /** The wording when it can be pressed. Default "Send again". */
  readonly label?: string | undefined
}

/** "Send again", which waits with a countdown between sends. */
export function ResendButton(props: ResendButtonProps): SolidElement {
  const ui = useAuthUI()
  return h(
    Button,
    {
      type: 'button',
      variant: 'secondary',
      disabled: () => props.resendIn > 0 || props.busy,
      onClick: (event: unknown) => props.onSend(event),
    },
    () => {
      const { t } = ui()
      return props.resendIn > 0
        ? t('actions.resendIn', { seconds: props.resendIn })
        : (props.label ?? t('actions.resend'))
    },
  ) as unknown as SolidElement
}

/** "Other ways to sign in", on a screen that was opened from the sign-in page. */
export function backLink(
  ui: Accessor<AuthUIValue>,
  props: { readonly onBack?: ((event?: unknown) => void) | undefined },
): unknown {
  if (!props.onBack) return null
  return h(LinkButton, {
    label: () => ui().t('actions.otherOptions'),
    onClick: (_event: unknown) => props.onBack?.(undefined),
  })
}

export { Field, type FieldProps, PasswordField } from './fields'
