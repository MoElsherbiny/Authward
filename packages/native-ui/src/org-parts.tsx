import { initials, safeLogo } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import { useAuthUI } from './context'
import { Button, useStyles } from './primitives'

/** One choice of a {@link Choice}. */
export interface ChoiceOption {
  readonly value: string
  readonly label: string
}

/**
 * Picks one value from a short list, such as a role or a key's lifetime. Each option is
 * a radio with a 40-point target, so screen readers say which one is chosen.
 */
export function Choice(props: {
  readonly label: string
  readonly value: string
  readonly options: readonly ChoiceOption[]
  readonly onChange: (value: string) => void
  readonly disabled?: boolean | undefined
  readonly hideLabel?: boolean | undefined
}): ReactNode {
  const s = useStyles()
  return (
    <View style={s.field}>
      {props.hideLabel ? null : <Text style={s.label}>{props.label}</Text>}
      <View role="radiogroup" aria-label={props.label} style={s.row}>
        {props.options.map((option) => {
          const on = option.value === props.value
          return (
            <Pressable
              key={option.value}
              role="radio"
              aria-checked={on}
              aria-disabled={props.disabled || undefined}
              disabled={props.disabled}
              onPress={() => {
                if (!on) props.onChange(option.value)
              }}
              style={[s.chip, on && s.chipOn, props.disabled && s.disabled]}
            >
              <Text style={[s.label, on && s.chipTextOn]}>{option.label}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

/** Copies a secret with the provider's `copyText`, or hides itself when there is none. */
export function CopyButton(props: { readonly text: string }): ReactNode {
  const { t, copyText } = useAuthUI()
  const [copied, setCopied] = useState(false)
  if (!copyText) return null
  const copy = (): void => {
    void Promise.resolve()
      .then(() => copyText(props.text))
      .then(() => setCopied(true))
      .catch(() => setCopied(false))
  }
  return (
    <Button variant="secondary" onPress={copy}>
      {t(copied ? 'actions.copied' : 'actions.copy')}
    </Button>
  )
}

const PICTURE = { width: 40, height: 40, borderRadius: 20 } as const

/** A round picture, or initials when there is no safe `https` picture. */
export function Avatar(props: {
  readonly name?: string | null | undefined
  readonly email?: string | null | undefined
  readonly image?: string | null | undefined
}): ReactNode {
  const s = useStyles()
  const src = safeLogo(props.image)
  return (
    <View style={s.avatar} aria-hidden>
      {src ? (
        <Image source={{ uri: src }} style={PICTURE} accessibilityIgnoresInvertColors />
      ) : (
        <Text style={s.avatarText}>{initials(props.name, props.email)}</Text>
      )}
    </View>
  )
}
