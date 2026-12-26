import type { UiLocale } from '../strings'
import { ptAccount } from './parts/pt-account'
import { ptFlows } from './parts/pt-flows'
import { ptOrg } from './parts/pt-org'
import { ptSignIn } from './parts/pt-sign-in'

/** Portuguese wording for every screen. Pass it as `locale`, or list it in `locales`. */
export const pt: UiLocale = {
  code: 'pt',
  dir: 'ltr',
  messages: { ...ptSignIn, ...ptAccount, ...ptOrg, ...ptFlows },
}
