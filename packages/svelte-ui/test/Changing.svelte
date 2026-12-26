<script lang="ts">
import type { UiClient } from '@authward/ui-core'
import { AuthUIProvider, OrganizationMembers } from '../src'

const { client }: { client: UiClient } = $props()
let organizationId = $state('org_acme')
let roles = $state.raw(['member', 'admin'])
</script>

<button
  type="button"
  id="same"
  onclick={() => {
    roles = [...roles]
  }}>same</button
>
<button
  type="button"
  id="other"
  onclick={() => {
    organizationId = 'org_beta'
  }}>other</button
>
<AuthUIProvider {client}><OrganizationMembers {organizationId} {roles} /></AuthUIProvider>
