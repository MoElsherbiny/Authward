import {
  AcceptInvitation,
  CreateOrganization,
  OrganizationMembers,
  OrganizationSwitcher,
} from '../../src'
import { member, ok, orgs } from './data'
import type { GalleryCase } from './types'

export const organizationCases: GalleryCase[] = [
  {
    id: 'organization-switcher',
    title: 'Organization switcher',
    group: 'Organizations',
    code: '<OrganizationSwitcher activeOrganizationId={session.activeOrganizationId} onSwitch={() => router.refresh()} />',
    seed: (c) => c.reply('/organization/list', ok(orgs)),
    node: <OrganizationSwitcher activeOrganizationId="o1" />,
  },
  {
    id: 'create-organization',
    title: 'Create organization',
    group: 'Organizations',
    code: '<CreateOrganization onCreated={() => router.refresh()} />',
    node: <CreateOrganization />,
  },
  {
    id: 'members',
    title: 'Members',
    group: 'Organizations',
    code: '<OrganizationMembers currentUserId={user.id} />',
    seed: (c) => {
      c.reply(
        '/organization/list-members',
        ok([member('m1', 'Ada', 'owner'), member('m2', 'Grace', 'admin')]),
      )
      c.reply(
        '/organization/list-invitations',
        ok([
          {
            id: 'i1',
            email: 'linus@example.com',
            role: 'member',
            status: 'pending',
            expiresAt: '2030-01-01T00:00:00Z',
          },
        ]),
      )
    },
    node: <OrganizationMembers organizationId="o1" currentUserId="u-m1" />,
  },
  {
    id: 'accept-invitation',
    title: 'Accept invitation',
    group: 'Organizations',
    code: '<AcceptInvitation invitationId={params.id} continueURL="/dashboard" />',
    seed: (c) =>
      c.reply(
        '/organization/get-invitation',
        ok({
          organizationName: 'Acme',
          role: 'admin',
          status: 'pending',
          inviterEmail: 'ada@example.com',
        }),
      ),
    node: <AcceptInvitation invitationId="inv_1" continueURL="/dashboard" />,
  },
]
