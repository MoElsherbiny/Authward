import type { AuthPageSession } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { OrganizationMembers } from '../forms/members'
import { CreateOrganization, OrganizationSwitcher } from '../forms/organizations'

/** The organization switcher, then members of the open one, then a form to create one. */
export function OrganizationPage(props: {
  readonly session: AuthPageSession
  readonly roles?: readonly string[] | undefined
  readonly onLeave?: (() => void) | undefined
  /** Runs after a switch or a new organization, so the page can load the new session. */
  readonly onChange?: (() => void) | undefined
}): ReactNode {
  const active = props.session.session.activeOrganizationId
  return (
    <>
      <OrganizationSwitcher activeOrganizationId={active} onSwitch={() => props.onChange?.()} />
      {active ? (
        <OrganizationMembers
          organizationId={active}
          currentUserId={props.session.user.id}
          roles={props.roles}
          onLeave={props.onLeave}
        />
      ) : null}
      <CreateOrganization onCreated={() => props.onChange?.()} />
    </>
  )
}
