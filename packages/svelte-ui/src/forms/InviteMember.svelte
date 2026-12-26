<!-- @component
Invites someone to an organization by email.
-->
<script lang="ts">
import { inviteMemberFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Field from '../Field.svelte'
import Form from '../Form.svelte'
import { roleLabel } from '../list-parts.js'
import Messages from '../Messages.svelte'
import Select from '../Select.svelte'
import { remake, useFlowState } from '../use-flow.svelte.js'

/** Invites someone to an organization by email. */
const props: {
  /** The organization to invite to. Defaults to the session's open one. */
  organizationId?: string | undefined
  /** The roles to offer. Defaults to member, admin and owner. */
  roles?: readonly string[] | undefined
  /** Runs after an invitation is sent. */
  onsent?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.organizationId, props.roles))
const flow = $derived(
  remake(key, () => {
    const { organizationId, roles } = props
    return inviteMemberFlow(ui().client, { organizationId, roles })
  }),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const roles = $derived(flow.roles.map((role) => ({ value: role, label: roleLabel(t, role) })))
function submit(): void {
  void flow.submit().then((done) => done && props.onsent?.())
}
</script>

<Form onsubmit={submit}>
  <h3 class={ui().cx('label')}>{t('titles.inviteMember')}</h3>
  <Messages error={current.error} notice={current.notice} />
  <Field
    label={t('labels.email')}
    type="email"
    inputmode="email"
    autocomplete="off"
    name="invite-email"
    value={current.values.email}
    error={current.fieldErrors.email}
    onchange={(value) => flow.setField('email', value)}
  />
  <Select
    label={t('labels.role')}
    value={current.values.role}
    options={roles}
    onchange={(value) => flow.setField('role', value)}
  />
  <Button busy={current.status === 'submitting'}>{t('actions.invite')}</Button>
</Form>
