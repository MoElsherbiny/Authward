import { afterEach } from 'vitest'
import { securitySuite } from '../../../tooling/ui-tests/security'
import { ui } from './lib'
import * as helpers from './render'

securitySuite({
  ...helpers,
  async mount(screen, props, client) {
    const view = await helpers.render(ui[screen], props, { client })
    afterEachCleanup.push(() => view.dispose())
    return view.container
  },
})
const afterEachCleanup: Array<() => void> = []
afterEach(() => {
  for (const dispose of afterEachCleanup.splice(0)) dispose()
})
