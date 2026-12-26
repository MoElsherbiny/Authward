import type { UiLocale } from '../strings'
import { deAccount } from './parts/de-account'
import { deFlows } from './parts/de-flows'
import { deOrg } from './parts/de-org'
import { deSignIn } from './parts/de-sign-in'

/** German wording for every screen. Pass it as `locale`, or list it in `locales`. */
export const de: UiLocale = {
  code: 'de',
  dir: 'ltr',
  messages: { ...deSignIn, ...deAccount, ...deOrg, ...deFlows },
}
