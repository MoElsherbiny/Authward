import type { FlowError, RequestStep } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useAuthUI } from './context'
import { NavLink } from './controls'
import { Hint } from './list-parts'
import { Button, Card, Messages, useStyles } from './primitives'

/** Asks someone to sign in or up first, with links that lead back to this page. */
export function SignInFirst(props: {
  readonly title: string
  readonly hint?: string | undefined
}): ReactNode {
  const { t, links } = useAuthUI()
  const s = useStyles()
  return (
    <Card title={props.title} subtitle={props.hint} step="sign-in">
      <View style={s.form}>
        <NavLink href={links.signIn} label={t('actions.signIn')} />
        <NavLink href={links.signUp} label={t('actions.noAccount')} />
      </View>
    </Card>
  )
}

/** The loading line of a page that reads something first. */
export function LoadingCard(props: { readonly title: string }): ReactNode {
  const { t } = useAuthUI()
  return (
    <Card title={props.title} step="loading">
      <Hint>{t('labels.loading')}</Hint>
    </Card>
  )
}

/** Says why a page couldn't load, with a button to try again. */
export function RetryCard(props: {
  readonly error: FlowError | null
  readonly onRetry: () => void
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return (
    <Card title={t('titles.requestFailed')} step="error">
      <View style={s.form}>
        <Messages error={props.error} notice={null} />
        <Button onPress={props.onRetry}>{t('actions.tryAgain')}</Button>
      </View>
    </Card>
  )
}

/** Every step of a request page except the question itself. `null` when it is time to ask. */
export function requestStep(
  t: (key: string) => string,
  state: { readonly step: RequestStep; readonly error: FlowError | null },
  page: { readonly title: string; readonly done: string; readonly onRetry: () => void },
): ReactNode {
  switch (state.step) {
    case 'ready':
      return null
    case 'loading':
      return <LoadingCard title={page.title} />
    case 'sign-in':
      return <SignInFirst title={page.title} />
    case 'error':
      return <RetryCard error={state.error} onRetry={page.onRetry} />
    case 'done':
      return <Card title={page.done} step="done" />
    case 'invalid':
      return (
        <Card
          title={t('titles.requestInvalid')}
          subtitle={t('hints.requestInvalid')}
          step="invalid"
        />
      )
  }
}

/** Facts about a request, as pairs of a label and a value. Unknown ones are left out. */
export function Details(props: {
  readonly rows: readonly (readonly [string, string | null])[]
}): ReactNode {
  const s = useStyles()
  const rows = props.rows.filter(([, value]) => value !== null && value !== '')
  if (rows.length === 0) return null
  return (
    <View style={s.field}>
      {rows.map(([label, value]) => (
        <View key={label} style={s.row}>
          <Text style={s.hint}>{label}</Text>
          <Text style={s.label}>{value}</Text>
        </View>
      ))}
    </View>
  )
}
