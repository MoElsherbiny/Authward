import type { UiLocale } from '../strings'
import { frAccount } from './parts/fr-account'
import { frFlows } from './parts/fr-flows'
import { frOrg } from './parts/fr-org'
import { frSignIn } from './parts/fr-sign-in'

/** French wording for every screen. Pass it as `locale`, or list it in `locales`. */
export const fr: UiLocale = {
  code: 'fr',
  dir: 'ltr',
  messages: { ...frSignIn, ...frAccount, ...frOrg, ...frFlows },
}
