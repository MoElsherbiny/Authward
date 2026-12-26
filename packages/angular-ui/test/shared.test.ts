import * as ReactUI from '@authward/react-ui'
import { authPageNames, resolveAuthPage } from '@authward/ui-core'
import { exportsSuite } from '../../../tooling/ui-tests/exports'
import { oneTapSuite } from '../../../tooling/ui-tests/one-tap'
import { pagesSuite } from '../../../tooling/ui-tests/pages'
import { accessibilitySuite, paritySuite } from '../../../tooling/ui-tests/parity'
import { screensSuite } from '../../../tooling/ui-tests/screens'
import { reactKit } from '../../react-ui/test/kit'
import readme from '../README.md?raw'
import { violations } from './axe'
import { angularKit } from './kit'
import { ui as Kit } from './lib'

screensSuite(angularKit)
// Angular screens sit in host elements drawn with display: contents, and its attribute
// selectors stay on the element. Neither changes layout or meaning, so both are left out.
paritySuite(angularKit, reactKit(ReactUI), (html) =>
  html.replace(/<\/?ag-[^>]*>/g, '').replace(/ (agbutton|agform)=""/g, ''),
)
accessibilitySuite(angularKit, violations)
const resolve = (address: string) => {
  const url = new URL(address, 'https://app.test')
  return resolveAuthPage(url.pathname, url.search, { pages: authPageNames })
}
pagesSuite(angularKit, resolve)
oneTapSuite(angularKit, resolve)
exportsSuite({ ...Kit }, readme, ['AuthPage'])
