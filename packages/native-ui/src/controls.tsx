import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useAuthUI } from './context'
import { useStyles } from './primitives'

/** A strength bar with a text label, so the score is never shown by color alone. */
export function StrengthMeter(props: {
  readonly score: number
  readonly label: string
}): ReactNode {
  const { t } = useAuthUI()
  const s = useStyles()
  return (
    <View style={s.field}>
      <View style={s.meter} aria-hidden>
        <View style={[s.meterFill, { width: `${(props.score / 4) * 100}%` }]} />
      </View>
      <Text accessibilityLiveRegion="polite" style={s.hint}>
        {t('labels.passwordStrength')}: {t(props.label)}
      </Text>
    </View>
  )
}

/** A link to another screen, shown only when the provider kept a safe address for it. */
export function NavLink(props: {
  readonly href: string | undefined
  readonly label: string
}): ReactNode {
  const { navigate, linkTarget } = useAuthUI()
  const s = useStyles()
  const href = linkTarget(props.href)
  if (!href) return null
  return (
    <Pressable role="link" onPress={() => navigate(href)} style={s.link}>
      <Text style={s.linkText}>{props.label}</Text>
    </Pressable>
  )
}

/** A labeled checkbox with a 40-point target. */
export function Checkbox(props: {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
}): ReactNode {
  const s = useStyles()
  return (
    <Pressable
      role="checkbox"
      aria-checked={props.checked}
      onPress={() => props.onChange(!props.checked)}
      style={s.check}
    >
      <View style={[s.box, props.checked && s.boxOn]} />
      <Text style={s.label}>{props.label}</Text>
    </Pressable>
  )
}
