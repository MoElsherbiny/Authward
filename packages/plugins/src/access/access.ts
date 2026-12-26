/**
 * Role-based access checks that give the same answer on the server and in the browser.
 * Nothing here touches the network or the database.
 * @module
 */

import { AuthwardError } from '@authward/core'

/** Every resource and the actions it allows, such as `{ project: ['create', 'delete'] }`. */
export type Statements = Readonly<Record<string, readonly string[]>>

/** What a role may do: for each resource, a subset of its actions. */
export type Grants<S extends Statements> = { readonly [K in keyof S]?: readonly S[K][number][] }

/** A permission to check: `'project:delete'`, or `{ project: ['delete'] }` for several. */
export type PermissionRequest<S extends Statements = Statements> =
  `${keyof S & string}:${string}` | Grants<S>

/** A role made with {@link AccessControl.newRole}. */
export interface Role<S extends Statements = Statements> {
  readonly statements: Grants<S>
  /** Whether this role allows every action asked for. */
  authorize(request: PermissionRequest<S>): boolean
}

/** Makes roles over one set of statements. */
export interface AccessControl<S extends Statements = Statements> {
  readonly statements: S
  newRole(grants: Grants<S>): Role<S>
}

/** Turns `'project:delete'` or `{ project: ['delete'] }` into resource and action pairs. */
export function permissionPairs(request: PermissionRequest): [string, string][] {
  if (typeof request === 'string') {
    const at = request.indexOf(':')
    if (at <= 0 || at === request.length - 1) return [['', '']]
    return [[request.slice(0, at), request.slice(at + 1)]]
  }
  const pairs: [string, string][] = []
  for (const [resource, actions] of Object.entries(request))
    for (const action of (actions as readonly string[] | undefined) ?? [])
      pairs.push([resource, action])
  return pairs
}

function allows(grants: Grants<Statements>, resource: string, action: string): boolean {
  if (!Object.hasOwn(grants, resource)) return false
  const actions = (grants as Record<string, readonly string[] | undefined>)[resource]
  return Array.isArray(actions) && actions.includes(action)
}

/**
 * Starts an access control set. Roles can only grant actions the statements list, so a typo
 * fails when the role is made, not when a user is refused.
 * @example
 * const ac = createAccessControl({ project: ['create', 'delete'] } as const)
 * const editor = ac.newRole({ project: ['create'] })
 * editor.authorize('project:delete') // false
 */
export function createAccessControl<const S extends Statements>(statements: S): AccessControl<S> {
  const bad = Object.keys(statements).find((resource) => !/^[A-Za-z0-9_-]+$/.test(resource))
  if (bad !== undefined)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `Resource "${bad}" may use only letters, digits, dashes and underscores.`,
    })
  return {
    statements,
    newRole(grants) {
      const cloned: Record<string, readonly string[]> = {}
      for (const [resource, actions] of Object.entries(grants as Grants<Statements>)) {
        const copy: string[] = []
        for (const action of actions ?? []) {
          if (!(Object.hasOwn(statements, resource) && statements[resource]?.includes(action)))
            throw new AuthwardError('INVALID_OPTIONS', {
              message: `Unknown permission "${resource}:${action}".`,
            })
          copy.push(action)
        }
        Object.defineProperty(cloned, resource, {
          value: Object.freeze(copy),
          enumerable: true,
        })
      }
      const frozen = Object.freeze(cloned) as Grants<S>
      return {
        statements: frozen,
        authorize: (request) => {
          const pairs = permissionPairs(request)
          return pairs.length > 0 && pairs.every(([r, a]) => allows(frozen, r, a))
        },
      }
    },
  }
}

/** A member's roles as stored: one name or a comma-separated list. */
export function parseRoles(value: string | readonly string[]): string[] {
  const list = typeof value === 'string' ? value.split(',') : [...value]
  return [...new Set(list.map((role) => role.trim()).filter((role) => role !== ''))]
}

/**
 * Whether any of a member's roles allows the request. Unknown role names allow nothing.
 * @example
 * hasPermission({ roles: 'admin', permission: 'member:delete', roleMap: defaultRoles })
 */
export function hasPermission(input: {
  readonly roles: string | readonly string[]
  readonly permission: PermissionRequest
  readonly roleMap: Readonly<Record<string, Pick<Role, 'statements'>>>
}): boolean {
  const pairs = permissionPairs(input.permission)
  if (pairs.length === 0) return false
  const grants = parseRoles(input.roles)
    .map((name) => (Object.hasOwn(input.roleMap, name) ? input.roleMap[name] : undefined))
    .filter((role) => role !== undefined)
  return pairs.every(([resource, action]) =>
    grants.some((role) => allows(role.statements, resource, action)),
  )
}
