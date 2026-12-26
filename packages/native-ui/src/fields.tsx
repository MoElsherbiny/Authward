import type { MessageKey } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { useAuthUI } from './context'
import { useStyles } from './use-styles'

/** One input type the fields support, with what the keyboard and autofill need. */
export type FieldKind =
  | 'name'
  | 'username'
  | 'email'
  | 'phone'
  | 'current-password'
  | 'new-password'
  | 'code'
  | 'user-code'
  | 'url'
  | 'organization'
  | 'text'

const KINDS = {
  name: { autoComplete: 'name', keyboardType: 'default', textContentType: 'name' },
  username: { autoComplete: 'username', keyboardType: 'default', textContentType: 'username' },
  phone: { autoComplete: 'tel', keyboardType: 'phone-pad', textContentType: 'telephoneNumber' },
  email: { autoComplete: 'email', keyboardType: 'email-address', textContentType: 'username' },
  'current-password': {
    autoComplete: 'current-password',
    keyboardType: 'default',
    textContentType: 'password',
  },
  'new-password': {
    autoComplete: 'new-password',
    keyboardType: 'default',
    textContentType: 'newPassword',
  },
  code: { autoComplete: 'one-time-code', keyboardType: 'default', textContentType: 'oneTimeCode' },
  'user-code': { autoComplete: 'off', keyboardType: 'default', textContentType: 'none' },
  url: { autoComplete: 'off', keyboardType: 'url', textContentType: 'URL' },
  organization: {
    autoComplete: 'off',
    keyboardType: 'default',
    textContentType: 'organizationName',
  },
  text: { autoComplete: 'off', keyboardType: 'default', textContentType: 'none' },
} as const

const CAPITALIZE = {
  name: 'words',
  organization: 'words',
  text: 'none',
  email: 'none',
  username: 'none',
  phone: 'none',
  'current-password': 'none',
  'new-password': 'none',
  code: 'none',
  'user-code': 'characters',
  url: 'none',
} as const

/** Settings for {@link Field}. */
export interface FieldProps {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly kind: FieldKind
  readonly error?: MessageKey | null | undefined
  readonly errorValues?: Readonly<Record<string, string | number>> | undefined
  readonly numeric?: boolean | undefined
  readonly autoFocus?: boolean | undefined
  readonly onSubmit?: (() => void) | undefined
  /** The most characters the field takes. Codes take 40 by default. */
  readonly maxLength?: number | undefined
  /** A line of help under the field. */
  readonly hint?: string | undefined
}

/** A labeled input. Its error is read out with the field and announced when it appears. */
export function Field(props: FieldProps): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  const kind = KINDS[props.kind]
  const secret = props.kind === 'current-password' || props.kind === 'new-password'
  const code = props.kind === 'code' || props.kind === 'user-code'
  const [shown, setShown] = useState(false)
  const [focused, setFocused] = useState(false)
  const error = props.error ? t(props.error, props.errorValues) : undefined
  const toggle = t(shown ? 'actions.hidePassword' : 'actions.showPassword')
  return (
    <View style={s.field}>
      <Text style={s.label}>{props.label}</Text>
      <View style={s.inputRow}>
        <TextInput
          style={[
            s.input,
            code && s.code,
            secret && { paddingEnd: 112 },
            error ? s.invalid : null,
            focused && s.focused,
          ]}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          value={props.value}
          onChangeText={props.onChange}
          onSubmitEditing={props.onSubmit}
          aria-label={props.label}
          accessibilityHint={error}
          autoComplete={kind.autoComplete}
          textContentType={kind.textContentType}
          keyboardType={props.numeric ? 'number-pad' : kind.keyboardType}
          secureTextEntry={secret && !shown}
          autoCapitalize={CAPITALIZE[props.kind]}
          autoCorrect={false}
          maxLength={props.maxLength ?? (code ? 40 : undefined)}
          autoFocus={props.autoFocus}
        />
        {secret ? (
          <Pressable
            role="button"
            aria-pressed={shown}
            hitSlop={4}
            onPress={() => setShown((value) => !value)}
            style={({ pressed }) => [s.inputAction, pressed && s.pressed]}
          >
            <Text style={s.inputActionText}>{toggle}</Text>
          </Pressable>
        ) : null}
      </View>
      {props.hint ? <Text style={s.hint}>{props.hint}</Text> : null}
      {error ? (
        <Text role="alert" accessibilityLiveRegion="polite" style={s.error}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}
