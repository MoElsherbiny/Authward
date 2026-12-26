import { errorText, type FlowError, type MessageKey, retryText } from '@authward/ui-core'
import { type ReactNode, useEffect, useRef } from 'react'
import { AccessibilityInfo, ActivityIndicator, Image, Pressable, Text, View } from 'react-native'
import { useAuthUI } from './context'
import type { Tokens } from './tokens'
import { useStyles } from './use-styles'

/** A screen's frame. Its title is a header, announced when the step changes. */
export function Card(props: {
  readonly title: string
  readonly subtitle?: string | undefined
  readonly step: string
  readonly children?: ReactNode
}): ReactNode {
  const { logo } = useAuthUI()
  const s = useStyles()
  const first = useRef(true)
  const { title } = props
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    AccessibilityInfo.announceForAccessibility(title)
  }, [title])
  return (
    <View style={s.card} testID={`ag-step-${props.step}`}>
      {logo ? (
        <Image
          source={{ uri: logo.src }}
          alt={logo.alt}
          resizeMode="contain"
          style={{ height: 40, width: 160, alignSelf: 'center' }}
        />
      ) : null}
      <Text role="heading" aria-level={2} style={s.title}>
        {props.title}
      </Text>
      {props.subtitle ? <Text style={s.subtitle}>{props.subtitle}</Text> : null}
      {props.children}
    </View>
  )
}

const ICON = { width: 18, height: 18 } as const

function buttonColor(tokens: Tokens, variant: string | undefined): string {
  if (variant === 'secondary') return tokens.foreground
  return variant === 'danger' ? tokens.dangerForeground : tokens.accentForeground
}

/** A button that shows progress and can't be pressed twice while busy. */
export function Button(props: {
  readonly children?: ReactNode
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly variant?: 'primary' | 'secondary' | 'danger' | undefined
  readonly onPress?: (() => void) | undefined
  /** A small picture before the text. Only pass an address that was checked. */
  readonly icon?: string | null | undefined
}): ReactNode {
  const s = useStyles()
  const { tokens } = useAuthUI()
  const off = Boolean(props.busy || props.disabled)
  const secondary = props.variant === 'secondary'
  const danger = props.variant === 'danger'
  return (
    <Pressable
      role="button"
      aria-busy={props.busy || undefined}
      aria-disabled={off || undefined}
      disabled={off}
      onPress={props.onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        danger && s.danger,
        off && s.disabled,
        pressed && !off && s.pressed,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator size="small" color={buttonColor(tokens, props.variant)} />
      ) : null}
      {props.icon ? <Image source={{ uri: props.icon }} alt="" style={ICON} /> : null}
      <Text style={[s.buttonText, secondary && s.secondaryText, danger && s.dangerText]}>
        {props.children}
      </Text>
    </Pressable>
  )
}

/** Shows the flow's error (announced at once) or notice (announced politely). */
export function Messages(props: {
  readonly error: FlowError | null
  readonly notice: MessageKey | null
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  if (props.error) {
    const wait = retryText(t, props.error)
    return (
      <>
        <Text role="alert" accessibilityLiveRegion="assertive" style={[s.alert, s.alertError]}>
          {errorText(t, props.error)}
        </Text>
        {wait ? (
          // Outside the alert, so a screen reader isn't told about every second.
          <Text aria-hidden style={s.hint}>
            {wait}
          </Text>
        ) : null}
      </>
    )
  }
  if (props.notice) {
    return (
      <Text role="status" accessibilityLiveRegion="polite" style={[s.alert, s.alertSuccess]}>
        {t(props.notice)}
      </Text>
    )
  }
  return null
}

/** A button that reads like a link, for a step back or another way. */
export function LinkButton(props: {
  readonly label: string
  readonly onPress: () => void
}): ReactNode {
  const s = useStyles()
  return (
    <Pressable role="button" onPress={props.onPress} style={s.link}>
      <Text style={s.linkText}>{props.label}</Text>
    </Pressable>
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
    <Button variant="secondary" disabled={waiting || props.busy} onPress={props.onSend}>
      {waiting
        ? t('actions.resendIn', { seconds: props.resendIn })
        : (props.label ?? t('actions.resend'))}
    </Button>
  )
}

export { Field, type FieldKind, type FieldProps } from './fields'
export { useStyles } from './use-styles'
