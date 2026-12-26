# Move your users to Authward

This guide moves the users of an existing app to Authward. Bring users over from Better Auth,
Auth.js, Clerk, Supabase, Firebase or Auth0 without asking anyone to reset their password.
`@authward/migrate` reads each system's export, creates the users with their linked sign-in methods,
phone numbers, roles and organizations, and checks their old password hashes. Whatever can't come
along is listed in the result.

You need an app with a working `createAuth` and its database tables created.
Try the whole move on a copy first.

The first time a user signs in, their hash is replaced with an Authward one, so old hashes
fade out on their own.

```sh
pnpm add @authward/migrate
```

It is a normal dependency, not a dev dependency: your app checks old passwords with it on every
sign-in until the last one is upgraded.

## 1. Accept the old hashes

Wrap your password hasher with `legacyPasswords`. New passwords still use Authward's
scrypt hasher, or the one you pass as `current`.

```ts
import { legacyPasswords } from '@authward/migrate'

export const auth = createAuth({
  // ...
  emailAndPassword: {
    enabled: true,
    password: legacyPasswords({
      // Only for Firebase. Copy these from the Firebase console:
      // Authentication, Users, the three dots menu, Password hash parameters.
      firebase: {
        signerKey: env.FIREBASE_SIGNER_KEY,
        saltSeparator: env.FIREBASE_SALT_SEPARATOR,
        rounds: 8,
        memCost: 14,
      },
    }),
  },
})
```

| Hash format                     | Where it comes from                                        |
| ------------------------------- | ---------------------------------------------------------- |
| bcrypt (`$2a$`, `$2b$`, `$2y$`) | Supabase, Clerk, Auth0, and most Auth.js and custom apps   |
| Better Auth scrypt (`salt:key`) | Better Auth's default hasher                               |
| Firebase scrypt                 | Firebase Authentication, with your project's hash settings |

The checks run on every runtime, Cloudflare Workers included, with no Node.js APIs. bcrypt
costs from 4 to 14 are accepted; a hash with a higher cost is refused rather than tying up
the server, and the import lists those users. For argon2id, PBKDF2 and other formats, pass your own
check in `verifiers` and accept the hashes with `acceptHash`. Keep the Firebase signer key in a
secret, like any other key.

## 2. Export from the old system

| Source      | What to export                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Better Auth | Rows of the `user` and `account` tables, and of `twoFactor`, `organization`, `member` and `invitation` if you use them               |
| Auth.js     | Rows of the `users` and `accounts` tables, and your password column if you added one                                                 |
| Clerk       | The user CSV from the Clerk dashboard (Users, Export) for passwords, and the users from the Backend API for linked accounts and bans |
| Supabase    | Rows of `auth.users` and `auth.identities`, and of `auth.mfa_factors` to keep authenticator apps                                     |
| Firebase    | `firebase auth:export users.json --format=json`                                                                                      |
| Auth0       | The user export job (newline-delimited JSON), and the password hash export, which Auth0 support sends                                |

Treat these files like a database backup: they hold password hashes. Keep them off shared
drives and delete them once the import is done.

## 3. Map and import

Run the import once, from a script with your production configuration. Try it with
`dryRun: true` first: it checks every user and counts what would happen, writing nothing.

```ts
import { fromSupabase, importUsers } from '@authward/migrate'
import { auth } from './auth'

// The rows you exported in step 2.
const people = fromSupabase({
  users: supabaseUsers,
  identities: supabaseIdentities,
})

console.log(await importUsers(auth, people, { dryRun: true }))
const result = await importUsers(auth, people)
// { created: 1204, skipped: [{ email, reason }], failed: [], dropped: [{ email, what, why }],
//   withoutPassword: 37, withoutSignInMethod: [...], missingProviders: ['x'] }
```

The other sources work the same way:

```ts
import { readFile } from 'node:fs/promises'
import {
  fromAuth0,
  fromAuthJs,
  fromBetterAuth,
  fromClerk,
  fromFirebase,
  parseCsv,
  parseNdjson,
} from '@authward/migrate'

fromBetterAuth({ users, accounts })
fromAuthJs({ users, accounts, passwordField: 'password' })
fromClerk({
  csv: parseCsv(await readFile('clerk-users.csv', 'utf8')),
  users: clerkApiUsers,
})
fromFirebase(JSON.parse(await readFile('users.json', 'utf8')))
fromAuth0({
  users: parseNdjson(await readFile('auth0-users.json', 'utf8')),
  passwordHashes: parseNdjson(await readFile('auth0-hashes.json', 'utf8')),
})
```

You can also build the `ImportedUser` objects yourself for any other system.

Read the dry run before the real one. `missingProviders` names providers to set up first,
`withoutSignInMethod` lists who will need a password reset or a magic link, and `droppedCounts` says
how much of what stays behind.

## 4. Keep second factors and organizations

Add the plugins first: a phone number, username, role, ban or second factor is only kept when the
plugin for it is installed, and a banned user is not imported at all without `admin`.

```ts
import {
  betterAuthOrganizations,
  fromBetterAuth,
  importOrganizations,
  importUsers,
} from '@authward/migrate'
import { importTwoFactor } from '@authward/plugins'

await importUsers(auth, fromBetterAuth({ users, accounts, twoFactor: twoFactorRows }), {
  importTwoFactor,
})
await importOrganizations(auth, betterAuthOrganizations({ organizations, members, invitations }))
```

Better Auth encrypts authenticator secrets and backup codes with its own secret. Decrypt the
`secret` and `backupCodes` columns with its `symmetricDecrypt` before you pass the rows. Supabase
keeps secrets in `auth.mfa_factors`, in clear text unless your project encrypts them: pass the rows to
`fromSupabase` as `mfaFactors`. Firebase and Auth0 never export them.

## 5. Check it before you switch

1. Sign in as one user of each kind: with a password, with each provider, and with a second factor.
2. Look up a user in your own tables, and check the id still matches.
3. Import again just before you switch, to pick up people who signed up since. Users who are already
   there are skipped, so changes they made in the old system in between are not carried over.

## What the import does and doesn't do

- User ids are kept, so foreign keys in your own tables still point to the right user.
- Emails are trimmed and lower-cased, as Authward stores them.
- A user whose email or id already exists is skipped and reported, never overwritten.
  Running the import twice is safe.
- Each user and their accounts are written in one transaction, so a failure never leaves
  half a user behind.
- Linked accounts are kept, with provider names mapped to Authward's: `google.com` and
  `google-oauth2` become `google`, `twitter` becomes `x`, and `azure`, `azure-ad` and `windowslive`
  become `microsoft`. Configure those providers in Authward with the same client id, because some
  providers, Microsoft among them, give each app a different id for the same person. Try one user
  of each provider before the switch.
- **Clerk's CSV has no linked accounts.** With the CSV alone, someone who only ever used Google gets
  `ACCOUNT_NOT_LINKED`. Pass the API users too, or let verified emails link on first use:

  ```ts
  createAuth({ accountLinking: { trustedProviders: ['google'] } })
  ```

- OAuth access and refresh tokens are not imported. Users get fresh ones the next time they
  sign in with that provider.
- A password value that isn't one of the formats above is dropped and reported, never stored as a
  hash.
- Disabled Firebase users, blocked Auth0 users and other banned users arrive banned. Anonymous
  and deleted Supabase users are left out.
- Passkeys, sessions, SMS second factors, and roles you made at run time don't move.

## After the move

- Users who sign in get an Authward hash straight away. To see how many legacy hashes are
  left, count credential accounts whose `passwordHash` doesn't start with `$scrypt$`.
- Once that number stops falling, you can remove `legacyPasswords` and send the remaining
  users a password reset email.
- Users add their passkeys again and sign in once on each device. Users listed under `two-factor` in
  `dropped` set up their second factor again: until then a password alone protects them, so tell
  them soon.

Every option and field is in the [`@authward/migrate` reference](../api/migrate.md).
