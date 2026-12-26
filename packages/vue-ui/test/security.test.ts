import { afterEach } from 'vitest'
import { securitySuite } from '../../../tooling/ui-tests/security'
import { AcceptInvitation, ChangeEmail, DeleteAccount, Passkeys, TwoFactorSetup } from '../src'
import * as helpers from './render'

const ui = { TwoFactorSetup, AcceptInvitation, DeleteAccount, Passkeys, ChangeEmail }
securitySuite({
  ...helpers,
  async mount(screen, props, client) {
    const view = await helpers.render(ui[screen], props, { client })
    afterEachCleanup.push(() => view.app.unmount())
    return view.container
  },
})
const afterEachCleanup: Array<() => void> = []
afterEach(() => {
  for (const dispose of afterEachCleanup.splice(0)) dispose()
})
