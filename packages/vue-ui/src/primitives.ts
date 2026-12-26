import {
  type DefineSetupFnComponent,
  defineComponent,
  h,
  nextTick,
  ref,
  useId,
  type VNodeChild,
  watch,
} from 'vue'
import { useAuthUI } from './context'

/** Settings for {@link Card}. */
export interface CardProps {
  readonly title: string
  readonly subtitle?: string | undefined
  readonly step?: string | undefined
}

/** A screen's frame: heading, optional subtitle, content. The heading takes focus on step change. */
export const Card: DefineSetupFnComponent<CardProps> = defineComponent(
  (props: CardProps, { slots }) => {
    const ui = useAuthUI()
    const heading = ref<HTMLHeadingElement | null>(null)
    const titleId = useId()
    watch(
      () => props.step,
      () => void nextTick().then(() => heading.value?.focus()),
    )
    return () => {
      const { cx, logo } = ui.value
      return h(
        'section',
        { class: cx('card'), 'aria-labelledby': titleId, 'data-step': props.step },
        [
          logo ? h('img', { class: cx('logo'), src: logo.src, alt: logo.alt }) : null,
          h('h2', { class: cx('title'), id: titleId, ref: heading, tabindex: -1 }, props.title),
          props.subtitle ? h('p', { class: cx('subtitle') }, props.subtitle) : null,
          slots.default?.(),
        ],
      )
    }
  },
  { name: 'AgCard', props: ['title', 'subtitle', 'step'] },
)

/** A form that never reloads the page and never lets the browser's own popups take over. */
export const Form: DefineSetupFnComponent<{ readonly onSubmit: () => void }> = defineComponent(
  (props: { readonly onSubmit: () => void }, { slots }) => {
    const ui = useAuthUI()
    return () =>
      h(
        'form',
        {
          class: ui.value.cx('form'),
          novalidate: true,
          onSubmit: (event: Event) => {
            event.preventDefault()
            props.onSubmit()
          },
        },
        slots.default?.(),
      )
  },
  { name: 'AgForm', props: ['onSubmit'] },
)

/** The same column a form uses, for parts that send nothing by themselves. */
export const Stack: DefineSetupFnComponent<Record<never, never>> = defineComponent(
  (_props: Record<never, never>, { slots }) => {
    const ui = useAuthUI()
    return () => h('div', { class: ui.value.cx('form') }, slots.default?.())
  },
  { name: 'AgStack' },
)

/** Settings for {@link Button}. */
export interface ButtonProps {
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly variant?: 'primary' | 'secondary' | 'danger' | undefined
  readonly type?: 'submit' | 'button' | undefined
  readonly onClick?: (() => void) | undefined
}

/** A button that shows progress and can't be pressed twice while busy. */
export const Button: DefineSetupFnComponent<ButtonProps> = defineComponent(
  (props: ButtonProps, { slots }) => {
    const ui = useAuthUI()
    return () =>
      h(
        'button',
        {
          type: props.type ?? 'submit',
          class: ui.value.cx('button'),
          'data-variant': props.variant ?? 'primary',
          disabled: Boolean(props.busy || props.disabled),
          'aria-busy': props.busy || undefined,
          onClick: () => props.onClick?.(),
        },
        [
          props.busy ? h('span', { class: 'ag-spinner', 'aria-hidden': 'true' }) : null,
          slots.default?.(),
        ] as VNodeChild[],
      )
  },
  { name: 'AgButton', props: ['busy', 'disabled', 'variant', 'type', 'onClick'] },
)

/** A button that reads like a link, for a step back or another way. */
export const LinkButton: DefineSetupFnComponent<{
  readonly label: string
  readonly onClick: () => void
}> = defineComponent(
  (props: { readonly label: string; readonly onClick: () => void }) => {
    const ui = useAuthUI()
    return () =>
      h(
        'button',
        { type: 'button', class: ui.value.cx('link'), onClick: () => props.onClick() },
        props.label,
      )
  },
  { name: 'AgLinkButton', props: ['label', 'onClick'] },
)

/** Settings for {@link ResendButton}. */
export interface ResendButtonProps {
  /** Seconds to wait, from the flow's state. */
  readonly resendIn: number
  readonly busy?: boolean | undefined
  readonly onSend: () => void
  /** The wording when it can be pressed. Default "Send again". */
  readonly label?: string | undefined
}

/** "Send again", which waits with a countdown between sends. */
export const ResendButton: DefineSetupFnComponent<ResendButtonProps> = defineComponent(
  (props: ResendButtonProps) => {
    const ui = useAuthUI()
    return () => {
      const { t } = ui.value
      const waiting = props.resendIn > 0
      return h(
        Button,
        {
          type: 'button',
          variant: 'secondary',
          disabled: waiting || props.busy,
          onClick: () => props.onSend(),
        },
        () =>
          waiting
            ? t('actions.resendIn', { seconds: props.resendIn })
            : (props.label ?? t('actions.resend')),
      )
    }
  },
  { name: 'AgResendButton', props: ['resendIn', 'busy', 'onSend', 'label'] },
)

export { Field, type FieldProps, PasswordField } from './fields'
