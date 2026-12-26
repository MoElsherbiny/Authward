import { useMemo } from 'react'
import { useAuthUI } from './context'
import type { Styles } from './style-names'
import { makeStyles } from './styles'

/** The styles for the provider's current palette, with the app's own on top. */
export function useStyles(): Styles {
  const { tokens, styles } = useAuthUI()
  return useMemo(() => makeStyles(tokens, styles), [tokens, styles])
}
