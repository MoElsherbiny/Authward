<!-- @component
Lets a signed-in person sign in another device, such as a TV or a terminal, with the code it shows. It says which app asked, when and from where before they decide.
-->
<script lang="ts">
import { deviceApprovalFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Details from '../Details.svelte'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import { formatDate } from '../list-parts.js'
import Messages from '../Messages.svelte'
import SignInFirst from '../SignInFirst.svelte'
import Stack from '../Stack.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/**
 * Lets a signed-in person sign in another device, such as a TV or a terminal, with the code
 * it shows. It says which app asked, when and from where before they decide.
 */
const props: {
  /** The value of `?user_code=`. It fills the field in; the person still confirms it. */
  userCode?: string | null | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.userCode))
const flow = $derived(
  remake(key, () => deviceApprovalFlow(ui().client, { userCode: props.userCode })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const data = $derived(current.data)
const busy = $derived(current.status === 'submitting')
</script>

{#if current.step === 'sign-in'}
  <SignInFirst title={t('titles.device')} />
{:else if current.step === 'approved'}
  <Card title={t('titles.deviceApproved')} subtitle={t('hints.deviceApproved')} step="approved" />
{:else if current.step === 'denied'}
  <Card title={t('titles.deviceDenied')} subtitle={t('hints.deviceDenied')} step="denied" />
{:else if current.step === 'review' && data}
  <Card
    title={t('titles.deviceReview')}
    subtitle={t('hints.deviceReview', { app: data.clientName })}
    step="review"
  >
    <Stack>
      <Messages error={current.error} notice={null} />
      <Details
        rows={[
          [t('labels.deviceCode'), data.userCode],
          [t('labels.requestedAt'), formatDate(ui().locale.code, data.requestedAt)],
          [t('labels.ipAddress'), data.ipAddress],
          [t('labels.program'), data.program],
        ]}
      />
      <Button type="button" {busy} onclick={() => void flow.approve()}>
        {t('actions.approveDevice')}
      </Button>
      <Button type="button" variant="secondary" disabled={busy} onclick={() => void flow.deny()}>
        {t('actions.denyDevice')}
      </Button>
    </Stack>
  </Card>
{:else}
  <Card title={t('titles.device')} subtitle={t('hints.device')} step="code">
    <Form onsubmit={() => void flow.submitCode()}>
      <Messages error={current.error} notice={null} />
      <Field
        label={t('labels.deviceCode')}
        name="user-code"
        autocomplete="off"
        maxlength={40}
        code
        value={current.values.userCode}
        onchange={(value) => flow.setField('userCode', value)}
        error={current.fieldErrors.userCode}
      />
      <Button {busy}>{t('actions.continue')}</Button>
    </Form>
  </Card>
{/if}
