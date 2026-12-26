# Testing your app

`@authward/test-utils/app` gives your tests a ready auth instance, users, signed-in requests and
an inbox. It works with any test runner.

```sh
pnpm add -D @authward/test-utils @authward/memory
```

## Test a protected route

`createTestAuth` takes the same options as `createAuth`. It fills in a random secret, a password
hasher that doesn't slow tests down, and an inbox in place of an email service, and it turns rate
limits off. Whatever you pass wins.

```ts
import { memoryAdapter } from '@authward/memory'
import { admin } from '@authward/plugins/admin'
import { createTestAuth } from '@authward/test-utils/app'

const { auth, signInAs } = createTestAuth({ database: memoryAdapter(), plugins: [admin()] })
const app = createApp(auth) // your own app, given the auth instance to use

test('only admins see the report', async () => {
  const boss = await signInAs({ role: 'admin' })
  const person = await signInAs()

  expect((await app.request('/report', { headers: boss.headers })).status).toBe(200)
  expect((await app.request('/report', { headers: person.headers })).status).toBe(403)
  expect((await app.request('/report')).status).toBe(401)
})
```

`signInAs` creates the user when you pass fields or nothing, and signs in an existing one when you
pass a user or an id. It writes the session straight to the database, so it skips the sign-in form,
two-factor and lockout. `headers` holds the cookie and your app's origin, so writes pass the CSRF
check.

`createUser` makes a user without signing in. Add a `password` to test the sign-in form itself.
Users have a verified email unless you pass `emailVerified: false`.

## Test your own auth file

To test the instance your app really uses, point it at a test database and pass it to
`testHelpers`. The helpers write users and sessions to that database, so never give them a live
one.

```ts
import { testHelpers } from '@authward/test-utils/app'
import { auth } from '../src/auth'

const { signInAs } = testHelpers(auth)
```

If signing up in many tests is slow, set `emailAndPassword.password` to `plainTextHasher` in the
test environment only. It stores passwords as they are.

## Read the emails

```ts
const { auth, createUser, inbox } = createTestAuth({ database: memoryAdapter() })
await createUser({ email: 'ada@example.com', password: 'the first passphrase' })

await auth.api.requestPasswordReset({ body: { email: 'ada@example.com' } })
await expect.poll(() => inbox.all('ada@example.com')).toHaveLength(1)

const { url, code } = inbox.last('reset-password', 'ada@example.com')
```

`url` is the link in the message and `code` its token or code. Password resets are sent after the
response, so wait for the message as above. The kinds are
`reset-password`, `verify-email`, `security-notice`, `delete-account` and `change-email`. For
plugins, make the inbox first and give it to both:

```ts
import { memoryAdapter } from '@authward/memory'
import { emailOtp } from '@authward/plugins'
import { createInbox, createTestAuth } from '@authward/test-utils/app'

const inbox = createInbox()
const { auth } = createTestAuth({
  database: memoryAdapter(),
  inbox,
  plugins: [emailOtp({ sendVerificationOTP: inbox.capture('email-otp') })],
})
```

## Sign in a browser

`cookies` has the shape Playwright takes:

```ts
const { cookies } = await signInAs({ email: 'ada@example.com' })
await context.addCookies([...cookies])
await page.goto('/account')
```

The auth instance in the test and the one behind the page must share a database, `baseURL` and
secret.

## Move the clock

Authward reads the time from `Date`, so your runner's fake timers work. Fake only `Date`, or
promises that wait on a timer never finish:

```ts
vi.useFakeTimers({ toFake: ['Date'] })
const { headers } = await signInAs()
vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000)
expect(await auth.api.getSession({ headers })).toBeNull()
vi.useRealTimers()
```

The session above is gone after 8 days, because a session lasts 7 days without use by default.
