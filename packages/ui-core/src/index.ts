/**
 * @authward/ui-core: headless state machines for every sign-in and account flow. They
 * hold no markup, so React, Vue, Svelte, Solid, Angular and React Native views can share
 * one tested behavior.
 * @packageDocumentation
 */

export type { TwoFactorData } from './after-sign-in'
export type { AppSignIn, FlowOptions, UiClient } from './client'
export { type Cooldown, createCooldown } from './cooldown'
export { type DeviceInfo, describeDevice } from './device'
export { clock, errorText, retryText, scopeText } from './error-text'
export { errorFromQuery, GENERIC_ERROR, toFlowError } from './errors'
export {
  canConfirmPassword,
  defaultFeatures,
  featuresFrom,
  fetchFeatures,
  type SignInMethod,
  signInMethods,
  type UiFeatures,
} from './features'
export { baseOf, createEngine, type Engine, type Outcome, type RunOptions } from './flow'
export * from './flows/index'
export { passwordIcons } from './icons'
export type { ListBase, ListState, ListStatus } from './list'
export type { OneTapNeighbor, OneTapSettings } from './one-tap'
export {
  type AccountPageSettings,
  type AccountSections,
  type AuthPageSession,
  accountSections,
  authPageOneTap,
  authPageSettings,
  openPage,
  toAuthPageSession,
} from './page-session'
export {
  type AuthPageLinks,
  type AuthPageName,
  type AuthPageRoute,
  type AuthPagesOptions,
  authPageNames,
  authPageNeedsSession,
  authPageRedirect,
  defaultAuthPages,
  resolveAuthPage,
} from './pages'
export type { AuthPageSearch } from './pages-address'
export type {
  PasskeyActions,
  PasskeyUse,
  RegisterPasskey,
  SignInWithPasskey,
} from './passkey'
export {
  type AuthLinks,
  type AuthUISettings,
  type AuthUIValue,
  authUIValue,
  type ProviderOption,
  providerIcon,
  settingsKey,
} from './settings'
export { type StepUpGate, type StepUpNeed, stepUpGate } from './step-up'
export { passwordStrength, type Strength, type StrengthScore } from './strength'
export {
  ar,
  defineUiLocale,
  en,
  type Messages,
  missingKeys,
  type PluralForm,
  pickUiLocale,
  translate,
  type UiLocale,
  type UiMessageKey,
  uiLocales,
} from './strings'
export {
  authwardTailwindCss,
  authwardTailwindPreset,
  shadcnTheme,
  type TailwindPreset,
} from './tailwind'
export {
  type Appearance,
  authwardStyles,
  droppedThemeValues,
  type Logo,
  type SafeLogo,
  safeLinkHref,
  type Theme,
  type ThemeInput,
  themeStyle,
  type UiElement,
} from './theme'
export type { FieldErrors, FlowBase, FlowError, FlowState, FlowStatus, MessageKey } from './types'
export {
  check,
  cleanCode,
  cleanPhone,
  code,
  email,
  name,
  password,
  phone,
  type Rule,
  required,
  safeRedirect,
} from './validate'
