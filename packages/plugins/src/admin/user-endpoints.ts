import {
  AuthwardError,
  checkNewPassword,
  createCredentialAccount,
  createEndpoint,
  type EndpointContext,
  emitEvent,
  findUserByEmail,
  readAdditionalInput,
  type Where,
} from '@authward/core'
import { parseRoles } from '../access/access'
import type { Get, Post } from '../shared/endpoint-types'
import { adminError } from './errors'
import {
  type CreateUserBody,
  createUserBody,
  type ListUsersQuery,
  listUsersQuery,
  type UpdateUserBody,
  type UserIdQuery,
  updateUserBody,
  userIdQuery,
} from './schemas'
import {
  type AdminCaller,
  adminUser,
  audit,
  coversRoles,
  requireAdmin,
  targetUser,
  type UserRow,
} from './service'
import type { AdminUser, ResolvedAdmin, UserPage } from './types'

/** The admin routes that read, create and edit users. */
export type UserEndpoints = {
  readonly listUsers: Get<'/admin/list-users', ListUsersQuery, UserPage>
  readonly getUser: Get<'/admin/get-user', UserIdQuery, AdminUser>
  readonly createUser: Post<'/admin/create-user', CreateUserBody, { user: AdminUser }>
  readonly adminUpdateUser: Post<'/admin/update-user', UpdateUserBody, { user: AdminUser }>
}

const flag = (value: string) => value === 'true'

/** Users who hold a role, alone or among others: roles are stored as `admin,support`. */
const holdsRole = (role: string): Where[] => [
  { field: 'role', value: role },
  { field: 'role', value: `${role},`, operator: 'starts_with', connector: 'OR' },
  { field: 'role', value: `,${role}`, operator: 'ends_with', connector: 'OR' },
  { field: 'role', value: `,${role},`, operator: 'contains', connector: 'OR' },
]

function listWhere(query: ListUsersQuery): Where[] {
  const where: Where[] = []
  // Conditions are read left to right, so the either-or group for a role comes first.
  if (query.filterField === 'role' && query.filterValue !== undefined)
    where.push(...holdsRole(query.filterValue))
  if (query.searchValue !== undefined)
    where.push({
      field: query.searchField ?? 'email',
      value: query.searchField === 'name' ? query.searchValue : query.searchValue.toLowerCase(),
      operator: 'contains',
    })
  if (query.filterField && query.filterField !== 'role' && query.filterValue !== undefined)
    where.push({ field: query.filterField, value: flag(query.filterValue) })
  return where
}

/**
 * Checks that every role exists and that the admin holds every permission they grant.
 * @throws AuthwardError ADMIN_ROLE_NOT_FOUND or ADMIN_PERMISSION_DENIED
 */
export function checkAssignable(
  settings: ResolvedAdmin,
  caller: AdminCaller,
  role: string,
): string {
  const roles = parseRoles(role)
  if (roles.length === 0 || roles.some((name) => !Object.hasOwn(settings.roles, name)))
    throw adminError('ADMIN_ROLE_NOT_FOUND')
  if (!coversRoles(settings, caller.user, roles)) throw adminError('ADMIN_PERMISSION_DENIED')
  return roles.join(',')
}

async function createOne(
  ctx: EndpointContext & { body: CreateUserBody },
  settings: ResolvedAdmin,
  caller: AdminCaller,
): Promise<UserRow> {
  const { context, body } = ctx
  const role = checkAssignable(settings, caller, body.role ?? settings.defaultRole)
  const extra = readAdditionalInput(context, body.data ?? {})
  if (await findUserByEmail(context.store, body.email))
    throw new AuthwardError('USER_ALREADY_EXISTS')
  const hasher = context.resolved.emailAndPassword.hasher
  if (body.password !== undefined)
    await checkNewPassword(context, body.password, { field: 'password', hints: [body.name] })
  const passwordHash = body.password === undefined ? null : await hasher.hash(body.password)
  const user = await context.store.transaction(async (store) => {
    const created = await store.create<UserRow>('user', {
      ...extra,
      name: body.name,
      email: body.email,
      emailVerified: body.emailVerified ?? false,
      image: null,
      role,
    })
    if (created && passwordHash) await createCredentialAccount(store, created.id, passwordHash)
    return created
  })
  if (!user) throw new AuthwardError('FORBIDDEN', { message: 'A hook stopped the new user.' })
  return user
}

/** Builds the admin routes that read, create and edit users. */
export function userEndpoints(settings: ResolvedAdmin): UserEndpoints {
  return {
    /** Lists users with search, filters, sorting and pagination. */
    listUsers: createEndpoint(
      '/admin/list-users',
      { method: 'GET', query: listUsersQuery },
      async (ctx): Promise<UserPage> => {
        await requireAdmin(ctx, settings, 'user:list')
        const { store } = ctx.context
        const where = listWhere(ctx.query)
        const limit = Math.max(1, ctx.query.limit ?? 50)
        const offset = ctx.query.offset ?? 0
        const sortBy = {
          field: ctx.query.sortBy ?? 'createdAt',
          direction: ctx.query.sortDirection ?? 'desc',
        }
        const [rows, total] = await Promise.all([
          store.findMany<UserRow>('user', { where, limit, offset, sortBy }),
          store.count('user', where),
        ])
        return { users: rows.map((row) => adminUser(ctx.context, row)), total, limit, offset }
      },
    ),
    /** Returns one user by id. */
    getUser: createEndpoint(
      '/admin/get-user',
      { method: 'GET', query: userIdQuery },
      async (ctx): Promise<AdminUser> => {
        const caller = await requireAdmin(ctx, settings, 'user:get')
        return adminUser(ctx.context, await targetUser(ctx, settings, caller, ctx.query.userId))
      },
    ),
    /** Creates a user with an email, name, role and optional password. */
    createUser: createEndpoint(
      '/admin/create-user',
      { method: 'POST', blockImpersonation: true, body: createUserBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:create')
        const user = await createOne(ctx, settings, caller)
        await emitEvent(ctx, { type: 'user.created', userId: user.id, actorId: caller.user.id })
        await audit(ctx, 'user-created', caller, user.id, { role: user.role })
        return { user: adminUser(ctx.context, user) }
      },
    ),
    /** Updates a user's fields, such as the name or picture. It can't change the email or password. */
    adminUpdateUser: createEndpoint(
      '/admin/update-user',
      { method: 'POST', blockImpersonation: true, body: updateUserBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:update')
        const target = await targetUser(ctx, settings, caller, ctx.body.userId)
        const { name, image, emailVerified, ...rest } = ctx.body.data
        const changes: Record<string, unknown> = {
          ...readAdditionalInput(ctx.context, rest, true),
          ...(name === undefined ? {} : { name }),
          ...(image === undefined ? {} : { image }),
          ...(emailVerified === undefined ? {} : { emailVerified }),
        }
        const fields = Object.keys(changes)
        if (fields.length === 0)
          throw new AuthwardError('VALIDATION_ERROR', { message: 'Nothing to update.' })
        const where = [{ field: 'id', value: target.id }]
        const updated = await ctx.context.store.update<UserRow>('user', where, changes)
        if (!updated) throw adminError('ADMIN_USER_NOT_FOUND')
        await audit(ctx, 'user-updated', caller, target.id, { fields })
        return { user: adminUser(ctx.context, updated) }
      },
    ),
  }
}
