import type { UiLocale } from '../strings'
import { esAccount } from './parts/es-account'
import { esFlows } from './parts/es-flows'
import { esOrg } from './parts/es-org'
import { esSignIn } from './parts/es-sign-in'

/** Spanish wording for every screen. Pass it as `locale`, or list it in `locales`. */
export const es: UiLocale = {
  code: 'es',
  dir: 'ltr',
  messages: { ...esSignIn, ...esAccount, ...esOrg, ...esFlows },
}
