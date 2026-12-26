# Getting started

Build a small app where people sign up, sign in and stay signed in. It takes about 10 minutes, and you
end up with a real database, not a demo in memory.

You need [Node.js](https://nodejs.org) 22.18 or newer, which runs TypeScript files directly. This
tutorial uses Express and SQLite because they need no setup. For another framework or database, run
`npx @authward/cli init` in your project instead: it writes the same files for your stack.

## 1. Create the project

```bash
mkdir my-app && cd my-app
npm init -y
npm pkg set type=module
npm install @authward/core @authward/kysely @authward/node kysely better-sqlite3 express
mkdir src public
```

## 2. Add the settings

Authward signs cookies with a secret. This creates a random one, and tells Authward its own address:

```bash
npx @authward/cli secret > .env
echo "AUTH_URL=http://localhost:3000" >> .env
echo ".env" >> .gitignore
echo "app.db" >> .gitignore
```

On Windows, run these in Git Bash, or create the two files by hand. `.env` holds the secret, so keep
it out of git.

## 3. Set up Authward

```ts
// src/auth.ts
import { createAuth } from '@authward/core'
import { kyselyAdapter } from '@authward/kysely'
import SQLite from 'better-sqlite3'
import { Kysely, SqliteDialect } from 'kysely'

const db = new Kysely<unknown>({ dialect: new SqliteDialect({ database: new SQLite('app.db') }) })

export const auth = createAuth({
  appName: 'My app',
  database: kyselyAdapter(db, { type: 'sqlite' }),
  emailAndPassword: { enabled: true },
})
```

`createAuth` reads `AUTH_SECRET` and `AUTH_URL` from the environment. If an option is wrong or
missing, it stops at start-up with a message that names the option.

## 4. Create the tables

```bash
npx @authward/cli migrate
```

It finds `src/auth.ts`, shows the SQL and asks before it runs. You get four tables: `user`,
`session`, `account` and `verification`. Run it again whenever you add a plugin.

## 5. Add the server

```ts
// src/server.ts
import { fromNodeHeaders, toNodeHandler } from '@authward/node'
import express from 'express'
import { auth } from './auth.ts'

const app = express()

app.all('/api/auth/*splat', toNodeHandler(auth)) // sign-up, sign-in, sign-out and the rest
app.use(express.static('public'))

app.get('/api/me', async (request, response) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
  if (!session) {
    response.status(401).json({ message: 'Sign in first' })
    return
  }
  response.json({ name: session.user.name, email: session.user.email })
})

app.listen(3000, () => console.log('http://localhost:3000'))
```

The first route serves every auth endpoint under `/api/auth`. `/api/me` is a route of your own: it
asks Authward who is signed in, and refuses everyone else.

## 6. Add a page

```html
<!-- public/index.html -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>My app</title>
  </head>
  <body>
    <p id="status">Loading…</p>

    <form>
      <label>Name <input name="name" autocomplete="name" /></label>
      <label>Email <input name="email" type="email" autocomplete="email" required /></label>
      <label>Password <input name="password" type="password" minlength="15" required /></label>
      <button value="sign-up/email">Sign up</button>
      <button value="sign-in/email">Sign in</button>
    </form>
    <button id="sign-out" type="button">Sign out</button>

    <script type="module">
      const status = document.querySelector('#status')

      async function post(path, body = {}) {
        const response = await fetch(`/api/auth/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (response.ok) return showUser()
        status.textContent = (await response.json()).message
      }

      async function showUser() {
        const response = await fetch('/api/me')
        const user = await response.json()
        status.textContent = response.ok ? `Signed in as ${user.name}` : user.message
      }

      document.querySelector('form').addEventListener('submit', (event) => {
        event.preventDefault()
        post(event.submitter.value, Object.fromEntries(new FormData(event.target)))
      })
      document.querySelector('#sign-out').addEventListener('click', () => post('sign-out'))
      showUser()
    </script>
  </body>
</html>
```

## 7. Try it

```bash
node --env-file=.env src/server.ts
```

Open <http://localhost:3000> and check that:

1. The page says "Sign in first".
2. A short password is refused. The default is at least 15 characters, so a phrase works well.
3. After you sign up with a longer one, it says "Signed in as" and your name.
4. It still does after you reload the page, and after you restart the server.
5. "Sign out" takes you back to "Sign in first", and "Sign in" works again.

The session is in a cookie that scripts on the page can't read. The database holds only a hash of it.

The log warns that no client IP is known. That is expected on your own machine. On a server, see
[client IP](api/sessions.md#client-ip-and-user-agent).

## What to do next

This app has no way back in for someone who forgets their password. Check what is missing with:

```bash
npx @authward/cli doctor
```

Then, in the order most apps need them:

| Next step                                    | Read                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| Confirm email addresses and reset passwords  | [Email and password](api/email-password.md), [Email templates](api/email-templates.md) |
| Use the typed client in React, Vue or others | [Typed client](api/client.md)                                                          |
| Skip building the forms                      | [Prebuilt screens](api/ui.md)                                                          |
| Add Google, GitHub and other providers       | [Social sign-in](api/social.md)                                                        |
| Add two-factor sign-in or passkeys           | [Plugins](api/plugins.md), [Passkeys](api/passkey.md)                                  |
| Move to PostgreSQL, MySQL or MongoDB         | [Database adapters](api/adapters.md)                                                   |
| Test your own code                           | [Testing your app](guides/testing-your-app.md)                                         |
| Go live                                      | [Operating Authward](guides/operating-authward.md)                                     |

Something not working? See [Troubleshooting](TROUBLESHOOTING.md).
