import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native'
import { useStyles } from './use-styles'

/**
 * A whole screen for one or more cards: it scrolls, stays clear of the keyboard and keeps the
 * first tap on a button working while the keyboard is open.
 */
export function AuthScreen(props: { readonly children?: ReactNode }): ReactNode {
  const s = useStyles()
  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={s.pageContent} keyboardShouldPersistTaps="handled">
        {props.children}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
