import { AuthwardError, type PluginUserDeletion } from '@authward/core'
import { ORGANIZATION_ERROR_CODES } from './errors'
import { solelyOwned } from './membership'
import { deleteOrganizationRows } from './rows'
import { eq, type ResolvedOrganization } from './service'

type Owned = Awaited<ReturnType<typeof solelyOwned>>

function refuse(owned: Owned): AuthwardError {
  return new AuthwardError('LAST_OWNER', {
    status: ORGANIZATION_ERROR_CODES.LAST_OWNER,
    message: 'Hand over or delete the organizations that only this user owns first.',
    issues: owned.map(({ id, name }) => ({ path: ['organization', id], message: name })),
  })
}

/**
 * Keeps an owner in every organization when a user is deleted. The only owner is refused,
 * with the organizations to hand over or delete; with `deleteEmptyOrganizations`, those with
 * nobody else in them are deleted too.
 */
export function organizationUserDeletion(settings: ResolvedOrganization): PluginUserDeletion {
  const blocking = (owned: Owned): Owned =>
    settings.deleteEmptyOrganizations ? owned.filter(({ members }) => members > 1) : owned
  return {
    async check(user, context) {
      const blocked = blocking(await solelyOwned(context.store, settings, user.id))
      if (blocked.length > 0) throw refuse(blocked)
    },
    async run(user, { store, context }) {
      const memberships = await store.findMany<{ organizationId: string }>('member', {
        where: eq({ userId: user.id }),
      })
      // Holding these rows makes an owner who is leaving right now wait for this deletion.
      const ids = memberships.map((row) => row.organizationId).sort()
      for (const id of ids) await store.updateMany('organization', eq({ id }), {})
      const owned = await solelyOwned(store, settings, user.id)
      const blocked = blocking(owned)
      if (blocked.length > 0) throw refuse(blocked)
      for (const { id } of owned) await deleteOrganizationRows(context, store, id)
      await store.deleteMany('relationship', eq({ subjectType: 'user', subjectId: user.id }))
      await store.updateMany('invitation', eq({ inviterId: user.id, status: 'pending' }), {
        status: 'canceled',
      })
    },
  }
}
