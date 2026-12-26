# Build a plugin

A plugin adds tables, endpoints, hooks, rate limits and sign-in checks to Authward.
Two-factor, trusted devices, risk checks and the audit log are all plugins built with the
same `AuthPlugin` shape you use here, so anything they do, yours can do.

This guide builds a small `notes` plugin: each user keeps private notes. It adds one table,
two endpoints and typed client methods. You need an app that already runs
[`createAuth`](../api/core.md) with a database.

## 1. Add a table

`schema` maps a model name to its fields. Fields named `id`, `createdAt` and `updatedAt` are
filled in for you. A `references` entry adds a foreign key; with `onDelete: 'cascade'` a
user's notes go when the user is deleted.

A plugin can also add fields to `user` or `session`, such as `{ user: { fields: { plan: ... } } }`.
Those fields are never read from sign-up or `update-user` bodies, so a user can't set them
for themselves. Set `input: true` on a field only when users may choose its value.

```ts
import type { ModelDefinition } from '@authward/core'

export const notesSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  note: {
    modelName: 'note',
    fields: {
      userId: {
        type: 'string',
        index: true,
        references: { model: 'user', field: 'id', onDelete: 'cascade' },
      },
      text: { type: 'string' },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
```

Once the plugin is in `createAuth` (step 3), run `npx @authward/cli generate`, and the CLI writes
the new table for your adapter. With the Kysely adapter, `npx @authward/cli migrate` creates it.
Adding a field to an existing model works the same way: name the model (`user`) and list only the
new fields.

## 2. Add endpoints

`createEndpoint(path, options, handler)` makes an endpoint. `options.body` and
`options.query` take any Standard Schema validator, such as zod. The handler gets:

- `ctx.body` and `ctx.query`, already validated and typed,
- `ctx.context.store`, the database: `create`, `findOne`, `findMany`, `update`, `updateMany`,
  `delete`, `deleteMany`, `count`, `increment` and `transaction`,
- `ctx.context.now()`, the current time,
- `requireSession(ctx)`, which returns `{ user, session }` or answers 401.

Throw `AuthwardError` with a code for errors; Authward turns it into a JSON answer with the
right status. Use `serverOnly: true` for endpoints only your server may call through
`auth.api`.

```ts
import { createEndpoint, requireSession } from '@authward/core'
import { z } from 'zod'

type NoteRow = { id: string; userId: string; text: string }

const addNote = createEndpoint(
  '/notes/add',
  { method: 'POST', body: z.object({ text: z.string().min(1).max(500) }) },
  async (ctx) => {
    const { user } = await requireSession(ctx)
    const note = await ctx.context.store.create<NoteRow>('note', {
      userId: user.id,
      text: ctx.body.text,
    })
    return { id: note?.id ?? null }
  },
)

const listNotes = createEndpoint('/notes/list', { method: 'GET' }, async (ctx) => {
  const { user } = await requireSession(ctx)
  const notes = await ctx.context.store.findMany<NoteRow>('note', {
    where: [{ field: 'userId', value: user.id }],
    sortBy: { field: 'createdAt', direction: 'desc' },
  })
  return { notes: notes.map(({ id, text }) => ({ id, text })) }
})
```

The path picks the client method: `/notes/add` becomes `authClient.notes.add()` and
`auth.api` uses the key you give the endpoint in step 3.

## 3. Put it together

```ts
import type { AuthPlugin } from '@authward/core'

const notesEndpoints = { addNote, listNotes }

export function notes(): AuthPlugin<typeof notesEndpoints> {
  return {
    id: 'notes',
    schema: notesSchema,
    endpoints: notesEndpoints,
    rateLimit: [{ path: '/notes/*', window: 60, max: 30 }],
  }
}
```

Type the return as `AuthPlugin<typeof yourEndpoints>`. That one type is what lets the server
API and the client know your endpoints.

```ts
export const auth = createAuth({ database, plugins: [notes()] })

await auth.api.listNotes({ headers: request.headers })
```

## 4. Use it on the client

The client reads your server's type, so the new methods are typed with no client code:

```ts
import { createAuthClient } from '@authward/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({
  baseURL: 'https://app.example.com', // leave out when the page and the auth routes share an origin
})

const { data } = await authClient.notes.list()
//      ^? { notes: { id: string; text: string }[] } | null
```

The client sends GET when you pass nothing or only `{ query }`, and POST for the rest. That is right
for both notes endpoints. Two cases need a small client plugin, which you ship as a function next to
the server plugin, as `twoFactorClient()` does:

- **A POST without a body**, such as a `/notes/clear` endpoint. Name its method in `pathMethods`, or
  the client asks with GET first.
- **A route that signs the user in or out**, such as a code check. List it in `sessionRoutes`, so the
  client reads the session again after it.

```ts
export function notesClient() {
  return { id: 'notes', pathMethods: { '/notes/clear': 'POST' } } as const
}

createAuthClient<typeof auth>({ plugins: [notesClient()] })
```

## 5. Go further

These are the other fields of `AuthPlugin`. The [type](../reference/api.md) lists every one.

| Field                         | What it does                                                 |
| ----------------------------- | ------------------------------------------------------------ |
| `hooks.before`, `hooks.after` | Run around the endpoints your `matcher` picks                |
| `middlewares`                 | Before hooks for one path, or a prefix like `/notes/*`       |
| `rateLimit`                   | Limits for your paths. The app's `rateLimit.customRules` win |
| `signIn`                      | Takes part in every sign-in, below                           |
| `userDeletion`                | Refuses a user's deletion, or cleans up inside it            |
| `onEvent`                     | Receives every security event, such as `sign-in.failed`      |
| `init`                        | Runs once when the auth context is ready                     |
| `validate`                    | Checks the options during `createAuth`                       |
| `runsAfter`, `runsBefore`     | The plugins yours must come after or before                  |
| `publicInfo`                  | Settings sign-in screens may read at `GET /ui-config`        |
| `$ERROR_CODES`                | Your error codes and their HTTP status                       |

- A **before hook** can stop the request by throwing. An **after hook** sees `responseHeaders` and can
  add cookies to them.
- **`publicInfo`** is open to anyone, so never put a secret in it. An example is `{ days: 30 }`.

### Take part in sign-in

`signIn` is an object of functions. All are optional:

- `inspect` adds facts about the attempt that other plugins can read.
- `assess` returns an `allow`, `challenge` or `block` decision, or nothing to have no opinion. The
  strictest answer of all plugins wins.
- `challengeMethods` lists the ways this user can prove who they are.
- `onSuccess` runs after the session starts.

### Rules that keep plugins safe

- `onSuccess` is best effort: an error is logged and the sign-in goes on. Set
  `signIn.onSuccessRequired: true` when a sign-in must not go on without it; the new session is then
  ended and the request fails.
- `onEvent` is a notice, not a guarantee. Each listener is tried once, plugins before the app's own
  `onEvent`, and an error is only logged. When security depends on a change, check the stored state when
  you read it, as `trustedDevices` does, or use `userDeletion` for clean-up.
- Plugins run in the order they are listed: hooks, sign-in checks and listeners. When yours depends on
  another, say so with `runsAfter: ['audit-log']` or `runsBefore`. `createAuth` refuses the wrong order.
- `validate(resolved, paths)` gets the path of every endpoint, so you can refuse options that name a
  route that doesn't exist.
- Only web APIs: no `node:` imports, so the plugin runs on Workers, Deno and Bun too.
- Store hashes, not tokens. `hashToken` from core does it.
- Emit events with `emitEvent(ctx, { type, userId, detail })` so the audit log sees your
  actions. Never put secrets in `detail`.
- Check who owns a row before you change it. Return 404, not 403, for rows that aren't the
  user's, so ids can't be probed.

## 6. Test and share it

Run your plugin in a real auth instance with [`createTestAuth`](testing-your-app.md), which signs users
in for you. Then show it in the **Show and tell** category of
[Discussions](https://github.com/MoElsherbiny/Authward/discussions). For ideas, see
[Plugins we'd like to see](../community/plugin-ideas.md).
