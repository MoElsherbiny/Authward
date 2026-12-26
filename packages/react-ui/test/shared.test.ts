import { authPageNames, resolveAuthPage } from '@authward/ui-core'
import { exportsSuite } from '../../../tooling/ui-tests/exports'
import { oneTapSuite } from '../../../tooling/ui-tests/one-tap'
import { pagesSuite } from '../../../tooling/ui-tests/pages'
import { accessibilitySuite } from '../../../tooling/ui-tests/parity'
import { screensSuite } from '../../../tooling/ui-tests/screens'
import { securitySuite } from '../../../tooling/ui-tests/security'
import readme from '../README.md?raw'
import * as Kit from '../src'
import * as ReactUI from '../src'
import { violations } from './axe'
import { reactKit } from './kit'
import { button, byLabel } from './render'

const kit = reactKit(ReactUI)

screensSuite(kit)
accessibilitySuite(kit, violations)
const resolve = (address: string) => {
  const url = new URL(address, 'https://app.test')
  return resolveAuthPage(url.pathname, url.search, { pages: authPageNames })
}
pagesSuite(kit, resolve)
oneTapSuite(kit, resolve)
securitySuite({
  ...kit,
  byLabel,
  button,
  mount: async (screen, props, client) =>
    (await kit.mount(screen, { client, props: { ...props } })).root,
})
exportsSuite({ ...Kit }, readme, ['AuthPage'])
