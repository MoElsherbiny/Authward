# Privacy: consent, data export and erasure

The `privacy` plugin covers the requests that privacy laws such as the GDPR, UK GDPR and
CCPA give your users: what they agreed to, a copy of their data, and having it removed.

```ts
import { createAuth } from '@authward/core'
import { auditLog, privacy } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    auditLog(),
    privacy({
      consents: {
        terms: { version: '2026-12', required: true },
        marketing: { version: '1' },
      },
      inactiveUserDays: 730,
      sendInactiveNotice: ({ user, deleteAt }) => mail.sendGoodbye(user.email, deleteAt),
    }),
  ],
})
```

List `privacy` after `auditLog`, so the audit row about a deleted account is written before
its personal fields are cleared. The other order is refused at start-up.

After adding it:

1. [Create its table and columns](cli.md#generate).
2. Add `privacyClient()` to your [auth client](#client).
3. Schedule the [retention job](#retention) once a day.

## Options

| Option               | Default                        | What it does                                                                                                 |
| -------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `consents`           | none                           | What users can agree to, each with the `version` of its text and `required`.                                 |
| `consentPaths`       | `['/sign-up/email']`           | Sign-up routes whose body carries `consent`.                                                                 |
| `userModels`         | none                           | Your tables that hold a user id without a foreign key, as `{ model: field }` or `{ model: [field, field] }`. |
| `onErase`            | none                           | Removes your own data about a user, inside the transaction that deletes or anonymizes them.                  |
| `eraseAuditLog`      | `true`                         | Clear who and where from audit events when a user is removed.                                                |
| `inactiveUserDays`   | off                            | Days without activity after which retention warns and then deletes an account (30 or more).                  |
| `inactiveNoticeDays` | `14`                           | Days between that warning and the deletion.                                                                  |
| `sendInactiveNotice` | needed with `inactiveUserDays` | Emails the warning. `false` if you warn users another way.                                                   |

## Consent

Send the purposes the user agreed to with sign-up:

```ts
await authClient.signUp.email({ name, email, password, consent: ['terms', 'marketing'] })
```

Sign-up fails with `CONSENT_REQUIRED` when a required purpose is missing. Each answer is
stored with the version, time, IP address and user agent, so you can show what someone agreed
to and when. Users who sign up another way, such as with Google, have no answer yet.

```ts
const { data } = await authClient.privacy.consents()
if (data && data.missing.length > 0) showConsentScreen(data.missing)

await authClient.privacy.consent({ purpose: 'marketing', granted: false })
```

Change a purpose's `version` when its text changes. Users whose latest yes was for an older
version show it in `missing` again. Answers are never overwritten: a withdrawal is a new row.

## Data export

```ts
const { data } = await authClient.privacy.export()
```

This calls `GET /privacy/export`, which gives the signed-in user everything stored about them: the
user row and every row of every table that names them, such as sessions, linked accounts, API keys,
organization memberships, invitations to their address, consents and audit events. Ids and addresses
of other people in those rows are left out. It needs a sign-in newer than `session.freshAge` and is
limited to 5 requests a minute.

Your server can export any user, for a request that came in by email or a support ticket:

```ts
const data = await auth.api.exportUserData({ body: { userId } })
```

Password hashes, tokens, secrets, keys, codes and fields marked `returned: false` are left out.
Tables are found from the schema: foreign keys to `user`, and fields a plugin marks as `personal`.
Name your own others in `userModels`. An email address only counts once the user has verified it.
A table with more than 50,000 rows is cut there and listed in `truncated`.

Each export emits `user.data-exported`, so the audit log shows when data left and, with `actorId`
in the body, who took it.

## Erasure

```ts
await auth.api.eraseUser({ body: { userId, mode: 'delete' } })
await auth.api.eraseUser({ body: { userId, mode: 'anonymize' } })
```

Both end the user's sessions at once and remove every row that names them, in one transaction: a
failure changes nothing. A row that is really about something else is kept with the person cleared
from it, such as an organization they created. The account can't be signed in to either way.

- **`delete`**, the default, removes the user row too. It is a normal deletion: it runs
  `user.deleteUser.beforeDelete` and `afterDelete`, and emits `user.deleted` and `user.erased`.
- **`anonymize`** keeps the user row, for records such as orders that must keep pointing at it. The
  row gets the name `Deleted user`, an email address that can't receive mail and no other personal
  values. It runs `onErase` but not the delete hooks.

Remove your own data in `onErase`. It joins the transaction and runs for every deletion, whoever
asked for it:

```ts
privacy({
  onErase: async ({ user, store }) => {
    await store.deleteMany('note', [{ field: 'authorId', value: user.id }])
  },
})
```

Plugins may refuse. The organization plugin does for an organization's only owner
(`LAST_OWNER`), so hand the organization over first. Pass `actorId` to record who asked.

Audit events stay, because they record what happened, but their user id, IP address and user
agent are cleared. The audit log still verifies: see [Audit log](audit-log.md#erasing-a-users-data).

The same clean-up runs when users delete their own account or an admin removes them.

One trace is left on purpose: with the `webhooks` plugin, the `user.deleted` delivery itself names
the user, so your other services can act on it. It goes after the plugin's `retentionDays`.

## Retention

Run retention daily from a scheduled job, such as a Cloudflare Cron Trigger or a cron job:

```ts
await auth.api.runPrivacyRetention({ body: {} })
// { expiredSessions: 12, expiredVerifications: 40, scheduledDeletions: 1,
//   inactiveUsers: ['u_7'], noticedUsers: ['u_9'], failedUsers: [], more: false }
```

It does everything `auth.api.purgeExpired()` does: it deletes expired rows and carries out
deletions whose grace period is over. You need only one of the two jobs.

With `inactiveUserDays` it also handles accounts nobody uses:

1. After that many days without activity the user gets a notice through `sendInactiveNotice`. If
   it can't be sent, nothing else happens and the next run tries again.
2. If they come back within `inactiveNoticeDays`, the notice is taken back.
3. Otherwise the account is deleted as `eraseUser` would. One that can't be, such as an only
   owner's, is listed in `failedUsers`.

Signing in, using a session (noted at most once per `session.updateAge`), and using an API key or
passkey all count as activity. A user with a live session is never touched, wherever sessions are
stored. Users from before you added the plugin count from the first run.

Pass `{ dryRun: true }` to change nothing and see the ids of who would be warned and deleted.

## Client

```ts
import { createAuthClient } from '@authward/client'
import type { auth } from './auth'
import { privacyClient } from '@authward/plugins/client'

export const authClient = createAuthClient<typeof auth>({ plugins: [privacyClient()] })
```

## Errors

| Code                | Status | When                                                       |
| ------------------- | ------ | ---------------------------------------------------------- |
| `CONSENT_REQUIRED`  | 400    | Sign-up left out a purpose marked `required`               |
| `UNKNOWN_CONSENT`   | 400    | The purpose is not one of your `consents`                  |
| `USER_NOT_FOUND`    | 404    | `exportUserData` or `eraseUser` got an id that isn't there |
| `SESSION_NOT_FRESH` | 403    | The user's own export needs a more recent sign-in          |

## Security

- **Protected exports.** `GET /privacy/export` requires a fresh session (`session.freshAge`), is
  rate-limited to 5 requests/min, is blocked during admin impersonation, caps tables at 50,000 rows,
  strips secrets, hashes and `returned: false` fields, and omits other users' identifiers. Every
  export emits `user.data-exported`.
- **Transactional erasure with integrity preserved.** `eraseUser` revokes sessions immediately and
  deletes or anonymizes records inside one database transaction so partial failures leave no
  inconsistent state. List `privacy` after `auditLog` (enforced at startup) so erasure anonymizes
  audit rows while keeping the HMAC chain verifiable.
- **Immutable consent history.** Consent withdrawals append a new timestamped record rather than
  overwriting prior consent evidence.
- **Server-only operator endpoints.** `exportUserData`, `eraseUser` and `runPrivacyRetention` are
  server-only (`auth.api`) and never reachable over HTTP.

## Related pages

- [Compliance guide](../guides/compliance.md): mapping Authward controls to GDPR, SOC 2 and HIPAA
- [Audit log](audit-log.md#erasing-a-users-data): how audit verification works after erasure
- [Email and password](email-password.md#deleting-with-a-grace-period): self-service account deletion
- [Operating Authward](../guides/operating-authward.md#scheduled-jobs): scheduling daily retention jobs
