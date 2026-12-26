import * as ReactUI from '@authward/react-ui'
import { authPageNames, resolveAuthPage } from '@authward/ui-core'
import { exportsSuite } from '../../../tooling/ui-tests/exports'
import { oneTapSuite } from '../../../tooling/ui-tests/one-tap'
import { pagesSuite } from '../../../tooling/ui-tests/pages'
import { accessibilitySuite, paritySuite } from '../../../tooling/ui-tests/parity'
import { screensSuite } from '../../../tooling/ui-tests/screens'
import { reactKit } from '../../react-ui/test/kit'
import readme from '../README.md?raw'
import * as Kit from '../src'
import { violations } from './axe'
import { vueKit } from './kit'

screensSuite(vueKit)
paritySuite(vueKit, reactKit(ReactUI))
accessibilitySuite(vueKit, violations)
const resolve = (address: string) => {
  const url = new URL(address, 'https://app.test')
  return resolveAuthPage(url.pathname, url.search, { pages: authPageNames })
}
pagesSuite(vueKit, resolve)
oneTapSuite(vueKit, resolve)
exportsSuite({ ...Kit }, readme, ['AuthPage'])
