# API keys

The `apiKey` plugin gives scripts, services and AI agents a key to call your API.

```ts
import { createAuth } from '@authward/core'
import { apiKey } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [apiKey({ grantablePermissions: { project: ['read'] } })],
})
```

```ts
import { createAuthClient } from '@authward/client'
import { apiKeyClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [apiKeyClient()] })
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds an `apiKey` table.

Keys are built to limit the damage of a leak, and to be rotated:

- A key is shown once, when it is made. Only its SHA-256 hash is stored, with a short visible
  `start` such as `agk_3fQa` so people can tell their keys apart.
- Every key starts with a prefix (`agk_` by default), so secret scanners can find a leaked one.
- Keys expire after 90 days by default, and can't be made to last more than a year unless you
  allow it.
- A key holds only the permissions it was given, and has its own request limit.
- A key stops working at once when it is disabled, rotated or deleted, or when its owner is
  banned or deleted.

## Managing keys

A signed-in user manages their own keys. Another user's key always reads as not found.

```ts
const { data } = await authClient.apiKey.create({ name: 'CI', permissions: { project: ['read'] } })
// Show data.key once, then never again.
await authClient.apiKey.list()
await authClient.apiKey.update({ keyId, enabled: false })
await authClient.apiKey.rotate({ keyId }) // the old key stops working at once
await authClient.apiKey.rotate({ keyId, gracePeriod: 3600 }) // or an hour later, at most 7 days
await authClient.apiKey.delete({ keyId })
```

| Name             | Method and path        | Notes                                      |
| ---------------- | ---------------------- | ------------------------------------------ |
| `createApiKey`   | `POST /api-key/create` | Needs a recent sign-in                     |
| `listApiKeys`    | `GET /api-key/list`    | Never returns a key or its hash            |
| `getApiKey`      | `GET /api-key/get`     | `keyId` in the query                       |
| `updateApiKey`   | `POST /api-key/update` | `name` and `enabled` only                  |
| `rotateApiKey`   | `POST /api-key/rotate` | Needs a recent sign-in; new key and expiry |
| `deleteApiKey`   | `POST /api-key/delete` |                                            |
| `issueApiKey`    | server only            | Any user or organization, any permissions  |
| `listApiKeysFor` | server only            | Keys of any user or organization           |
| `revokeApiKey`   | server only            | Turns a key off; its owner can't undo it   |
| `manageApiKey`   | server only            | Changes expiry, permissions, limit, state  |
| `verifyApiKey`   | server only            | Checks a key                               |

Rotating gives the key a new expiry (`expiresIn`, or the default), so it also revives an expired key.
A key that is turned off can't be rotated.

## Keys of an organization

With the `organization` plugin, pass `organizationId` to `create` and `list`. Such a key belongs to
the organization: it stays when the person who made it leaves, and goes when the organization is
deleted. Members need `api-key:create`, `api-key:read`, `api-key:update` or `api-key:delete` in their
role; owners and admins have them. `result.key.organizationId` says whose key it is, and `userId` is
`null`.

## Operators

For a leaked key, call `auth.api.revokeApiKey({ body: { keyId } })`, or use the
[admin plugin](admin.md)'s `/admin/list-api-keys` and `/admin/revoke-api-key`. The owner gets
`API_KEY_LOCKED` when they try to turn it on again. Keys of a user whom a directory deactivates are
locked the same way until the directory turns the user on again.

## Permissions

Users can ask only for `grantablePermissions` (none by default), and every key gets
`defaultPermissions`. Only your server can give other permissions, change a key's limit, or
make a key without a limit, through `auth.api.issueApiKey`:

```ts
const { key } = await auth.api.issueApiKey({
  body: { userId, name: 'Nightly export', permissions: { report: ['read'] }, rateLimit: null },
})
```

Permission names use lower-case letters, digits and dashes. Making, changing, rotating, revoking and
deleting a key emit `api-key.*` events for the audit log.

`grantablePermissions` can be a function of the user and their role in the organization. A key keeps
what it was given even when its owner is demoted, unless you add `authorize`, which runs at every
check and answers what the owner may do now:

```ts
apiKey({
  grantablePermissions: ({ role }) => ({
    project: role === 'owner' ? ['read', 'write'] : ['read'],
  }),
  authorize: async ({ user, key, roleIn }) => {
    if (!user) return key.permissions // an organization's key
    const role = await roleIn(await organizationOf(user.id)) // your own lookup
    return role ? { project: role === 'member' ? ['read'] : ['read', 'write'] } : null
  },
})
```

## Checking a key

Check the key in your API, on your server:

```ts
const key = request.headers.get('x-api-key') ?? ''
const result = await auth.api.verifyApiKey({ body: { key, permissions: { project: ['read'] } } })
if (!result.valid) return new Response(result.error, { status: 401 })
// result.key.userId is the owner, result.key.permissions what the key may do
```

`verifyApiKey` never throws for a bad key. It returns `{ valid: false, error }`, where `error` is
one of `INVALID_API_KEY`, `API_KEY_DISABLED`, `API_KEY_EXPIRED`, `API_KEY_FORBIDDEN` or
`API_KEY_RATE_LIMITED` (with `retryAfter` in seconds). Wrong, changed, rotated and foreign keys all
read as `INVALID_API_KEY`. Each valid check counts against the key's limit and updates
`requestCount`. The database counts, so parallel checks are each counted once and none is refused
while uses are left. `lastUsedAt` is updated at most once a minute.

`verifyApiKey` exists on `auth.api` only, never over HTTP, so nobody can use your auth server to
test guessed keys. A service that has no access to the auth server's database can't check keys. Give
its callers short-lived tokens instead: a [JWT](jwt.md) for a user, or [client
credentials](client-credentials.md) for a machine.

## Options

| Option                   | Default      | Description                                      |
| ------------------------ | ------------ | ------------------------------------------------ |
| `prefix`                 | `agk_`       | 2 to 10 lower-case letters or digits, then `_`   |
| `defaultExpiresIn`       | 90 days      | Seconds a key works when none is asked for       |
| `maxExpiresIn`           | 365 days     | Longest life a key can ask for                   |
| `allowNoExpiry`          | `false`      | Let `expiresIn: null` make a key that never ends |
| `maxKeysPerUser`         | `50`         | Most keys one user holds                         |
| `maxKeysPerOrganization` | `50`         | Most keys one organization holds                 |
| `defaultPermissions`     | none         | Permissions every key gets                       |
| `grantablePermissions`   | none         | Permissions users may ask for, or a function     |
| `authorize`              | none         | What a key's owner may do now, at every check    |
| `rateLimit`              | 100 a minute | `{ window, max }` per key, or `false`            |

Rate limits on the routes themselves: 10 a minute to make or rotate a key, 60 a minute on the rest.
While an admin is impersonating a user, they can see the user's keys but not make, change, rotate or
delete one.

## Error codes

| Code                               | Status | When                                                             |
| ---------------------------------- | ------ | ---------------------------------------------------------------- |
| `API_KEY_NOT_FOUND`                | 404    | No such key, or it is someone else's                             |
| `API_KEY_LIMIT_REACHED`            | 400    | The user or organization holds the most keys allowed             |
| `API_KEY_PERMISSION_NOT_GRANTABLE` | 403    | The permission is not in `grantablePermissions`                  |
| `API_KEY_EXPIRY_NOT_ALLOWED`       | 400    | Longer than `maxExpiresIn`, or no expiry without `allowNoExpiry` |
| `API_KEY_LOCKED`                   | 403    | An operator or a directory turned the key off                    |
| `API_KEY_TURNED_OFF`               | 400    | The key is off, so it can't be rotated                           |
| `SESSION_NOT_FRESH`                | 403    | Making or rotating needs a newer sign-in                         |

## Security

- **Hashed at rest, shown once.** Full key secrets are returned once on creation or rotation; only
  a SHA-256 hash and visible prefix (`agk_` by default, aiding secret scanners) are stored.
- **Server-only verification.** `verifyApiKey` is never exposed over HTTP, preventing key-probing
  oracles. Invalid, rotated and foreign keys return the same `INVALID_API_KEY` error.
- **Least privilege and live revocation.** Users can only request permissions in
  `grantablePermissions` (empty by default). Keys stop working immediately when revoked, rotated
  without a grace period, or when the owning user is banned, deleted or SCIM-deactivated. Use
  `authorize` to re-check current roles on every verification.
- **Fresh session and rate limits.** Creating and rotating keys require a fresh session and are
  limited to 10 requests/min (60/min on other key routes), while per-key usage limits count
  atomically in the database. Impersonating admins cannot create, change, rotate or delete keys.

## Related pages

- [Admin and user management](admin.md): listing and locking user API keys
- [Organizations](organization.md): organization-owned API keys and permissions
- [JWT and JWKS](jwt.md) and [Machine-to-machine access](client-credentials.md): stateless tokens for external services
- [Security incident runbooks](../security/runbooks.md): containing a leaked API key
