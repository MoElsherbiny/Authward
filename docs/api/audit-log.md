# Audit log

`auditLog()` keeps a record of every security event: sign-ups, sign-ins and failures,
challenges and blocks, password and email changes, sessions ended, two-factor changes, admin
actions and more. Users can read their own history. Your server can search everyone's,
export it, send it to a SIEM and prove that nobody changed it.

```ts
import { createAuth } from '@authward/core'
import { auditLog } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    auditLog({
      retentionDays: 90,
      retention: { 'admin.*': 365, 'sign-in.failed': 30 },
      forward: (event) => siem.send(event), // your own log service, optional
    }),
  ],
})
```

After adding it, [create its tables](cli.md#generate): `auditEvent` and `auditHead`.

It records every event of Authward and its plugins. The [event list](../reference/events.md) says what
each one means.

A SIEM, used below, is a service that collects security logs, such as Splunk or Elastic.

## Options

| Option           | Default     | What it does                                                                                             |
| ---------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `retentionDays`  | `90`        | Days to keep an event when no rule matches. Expired rows are deleted as new ones arrive, at most hourly. |
| `retention`      | none        | Days per event type, or per prefix ending in `*`. An exact type beats a prefix; a longer prefix wins.    |
| `events`         | every event | The event types to keep.                                                                                 |
| `forward`        | none        | Called with each stored event, in the background. Errors are logged and never lose the stored row.       |
| `forwardTimeout` | `5000`      | Milliseconds before a `forward` call is given up, 100 to 30 000.                                         |

A sign-in waits only for its own row to be stored, never for `forward` or for old rows to be
deleted. Forwarded events can arrive out of order, and when 200 calls are still running, new
events are skipped with a log line: export them later. On a serverless host, set
`advanced.waitUntil`, or the host may stop `forward` after the response.

Each row gets its expiry when it is written, so a rule change applies to new events. In a quiet app,
run `auth.api.purgeExpired()` daily, because expired rows otherwise wait for the next event. Rows
stay after a user is deleted until they expire: `userId` has no foreign key on purpose.

## Reading and exporting

| Call                         | Who can call it    | What it does                              |
| ---------------------------- | ------------------ | ----------------------------------------- |
| `authClient.auditLog.list`   | the signed-in user | Their own events                          |
| `auth.api.queryAuditEvents`  | your server only   | Anyone's events                           |
| `auth.api.exportAuditEvents` | your server only   | Events as `json`, `csv` or `ndjson` text  |
| `auth.api.verifyAuditLog`    | your server only   | Checks that no row was changed or removed |

```ts
const { data } = await authClient.auditLog.list({ query: { limit: 20 } })

const { events, total } = await auth.api.queryAuditEvents({
  query: { userId, type: 'admin.*', limit: 100 },
})
```

Events come newest first. Both calls take `type` (exact, or a prefix ending in `*`), `limit` (at most
200, default 50) and `offset`. `queryAuditEvents` also takes `userId`, `actorId`, `ipAddress`, `from`
and `to`, and so does `exportAuditEvents`.

### Export

CSV cells that start with `=`, `+`, `-` or `@` are prefixed so a spreadsheet won't run them.
`ndjson` is one event per line, the format most SIEMs and log shippers read. Server-only
calls aren't reachable over HTTP, so check who is asking before you pass their answer on.

One export answer holds up to 10,000 events, newest first. When there are more, `nextCursor` is
set: call again with it until it is `null`. The parts can be written to one file, because only
the first CSV part has a header. Events that arrive meanwhile don't shift the parts.

```ts
let cursor: string | undefined
do {
  const query = { format: 'csv' as const, from: yesterday, to: today, cursor }
  const part = await auth.api.exportAuditEvents({ query })
  await file.append(part.data)
  cursor = part.nextCursor ?? undefined
} while (cursor)
```

`readAuditEvents(context, query)` gives the same events in batches as an async iterator, for
sending them somewhere without building text.

## Tamper evidence

Each row is signed with an HMAC made from your auth secret, and carries the hash of the row
written before it. The end of each chain is signed too. Someone who can write to your database
but doesn't have the secret can't forge a signature, so `verifyAuditLog()` finds:

| Problem              | What happened                                                             |
| -------------------- | ------------------------------------------------------------------------- |
| `edited`             | A type, detail, time, person, IP address or expiry was changed or cleared |
| `unsigned`           | A row was added by hand, or its signature was removed                     |
| `duplicate`          | A signed row was copied in a second time                                  |
| `missing-previous`   | A row was deleted from the middle of the log before it expired            |
| `missing-newest`     | The newest rows were deleted, or the whole table was emptied              |
| `head-edited`        | The stored end of a chain was changed                                     |
| `heads-missing`      | There are events, but the ends of their chains were deleted               |
| `missing-checkpoint` | A row from your checkpoint is gone                                        |

```ts
const result = await auth.api.verifyAuditLog({
  query: { checkpoint: lastCheckpoint },
})
// { valid: true, checked: 1840, erased: 3, problems: [], checkpoint: 'W1sicThWLi4u...' }
await objectStore.put('audit-checkpoint', result.checkpoint)
```

**Keep the checkpoint outside the database.** Someone who empties both tables, or puts back an
older copy of both, leaves a log that is consistent in itself. `checkpoint` lists the newest rows,
so passing the last one to the next check catches that too. Store it where the database can't
reach, such as an object store with write-once retention.

Rows signed with a retired secret still verify while it is in `previousSecrets`. Several servers
writing at once each extend a chain of their own, and a new server takes over the chain of one
that has been quiet for ten minutes.

## Erasing a user's data

`eraseAuditUser(context, userId)` clears the person from the log for an erasure request: their
user id on events about them and on events they caused as an admin, with the IP address and user
agent of those events. The [`privacy` plugin](privacy.md#erasure) calls it for you when a user is
removed.

Each erasure is signed, so nobody else can pass off an edit as one. The events stay, so the record of
what happened is kept, and the log still verifies: `verifyAuditLog()` counts these rows as `erased`.

```ts
import { eraseAuditUser } from '@authward/plugins'

const context = await auth.$context
await eraseAuditUser(context, userId)
```

Event `detail` never holds passwords, tokens or full email addresses: Authward redacts
them before an event is stored.

## Related pages

- [Privacy](privacy.md): erasure, data export and retention jobs
- [Webhooks](webhooks.md): send the same events to your other services
- [Compliance](../guides/compliance.md): what auditors ask of a log
