# @authward/test-utils

`@authward/test-utils` helps you test an app that uses Authward, with signed-in users and an email
inbox for your tests. It also has the shared Vitest suites that every Authward database adapter and
framework integration must pass.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs (`platform: 'neutral'`), so
it also runs on Bun, Deno and Cloudflare Workers (`workerd`): see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
`@authward/test-utils/app` helpers work with any test runner; the shared Vitest suites require
optional peer `vitest` 4.1 or later, or 5. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add -D @authward/test-utils @authward/memory
# or
npm install -D @authward/test-utils @authward/memory
```

Install `vitest` as a dev dependency if you run the shared suites. The `runIntegrationSuite` example
below also imports `createAuth` from `@authward/core`, which stays in your regular `dependencies`.

## Quick start

### Test your app

`createTestAuth` takes the options of `createAuth` and fills in a secret, a fast password hasher and
an inbox:

```ts
import { memoryAdapter } from '@authward/memory'
import { createTestAuth } from '@authward/test-utils/app'
import { expect, test } from 'vitest'

const { auth, signInAs } = createTestAuth({ database: memoryAdapter() })

test('a signed-in user has a session', async () => {
  const { headers } = await signInAs({ email: 'ada@example.com' })
  const session = await auth.api.getSession({ headers })
  expect(session?.user.email).toBe('ada@example.com')
})
```

Send the same `headers` with a request to a route of your own. For an auth instance you already
have, `testHelpers(auth)` gives `createUser` and `signInAs`. Point it at a test database, because it
writes to it.

### Test an adapter or integration

In this example, `myAdapter`, `createTables`, `db` and `createMyApp` are yours, and
`runIntegrationSuite` uses `createAuth` from `@authward/core`:

```ts
import { createAuth } from '@authward/core'
import { runAdapterSuite, runIntegrationSuite, suitePlugin } from '@authward/test-utils'

runAdapterSuite({
  name: 'my-db',
  ids: 'string', // or 'serial' when the database generates ids
  make: async (setup) => {
    await createTables(setup.tables)
    return myAdapter(db)
  },
  close: () => db.close(),
})

runIntegrationSuite({
  name: 'my-framework',
  protectedPath: '/me', // a route that returns { email } for signed-in users
  make: () => {
    const app = createMyApp(createAuth({ ...options, plugins: [suitePlugin()] }))
    return { fetch: (request) => app.handle(request) }
  },
})
```

## What's included

- `@authward/test-utils/app`: `createTestAuth`, `testHelpers`, `createInbox` and `plainTextHasher`,
  a password hasher for tests only.
- `runAdapterSuite(options)` checks a database adapter: reads and writes, every `where` operator,
  paging, unique columns, atomic counts and transactions.
- `runIntegrationSuite(options)` checks a framework integration over HTTP: cookies, a wrong
  password, a cross-site `POST`, sign-out, unknown routes and a protected route.
- `runSecondaryStorageSuite` checks a store for sessions and rate limits, such as your own Redis
  one.
- `forwardTo(baseURL)` and `cookiesOf(response)` help with servers that listen on a port.

## Documentation

- [Build your own adapter](https://authward.buildwithsherbo.com/docs/adapters/custom)
- [Testing your app](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/testing-your-app.md)
- [Build a community adapter](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/community-adapter.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
