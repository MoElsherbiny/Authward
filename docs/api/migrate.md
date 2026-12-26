# @authward/migrate

Imports users from other auth systems and checks their old password hashes, so nobody has to reset
their password. This page is the reference. To do a move step by step, follow
[Move your users to Authward](../guides/migrating.md).

```sh
pnpm add @authward/migrate
```

```ts
import { createAuth } from '@authward/core'
import { fromAuthJs, importUsers, legacyPasswords } from '@authward/migrate'

export const auth = createAuth({
  // ...
  emailAndPassword: { enabled: true, password: legacyPasswords() },
})

// In a script you run once. `users` and `accounts` are the rows of the old tables.
const result = await importUsers(auth, fromAuthJs({ users, accounts }), { dryRun: true })
```

## `legacyPasswords(options?)`

Returns a `PasswordHasher` for `emailAndPassword.password`.

| Option          | Type                          | Default                | Description                                                     |
| --------------- | ----------------------------- | ---------------------- | --------------------------------------------------------------- |
| `current`       | `PasswordHasher`              | `createScryptHasher()` | Hashes new passwords and checks Authward hashes                 |
| `firebase`      | `FirebaseHashConfig`          | none                   | Firebase hash settings; needed for Firebase hashes              |
| `bcrypt`        | `(password, hash) => boolean` | built in               | A faster bcrypt check, such as `compare` from `@node-rs/bcrypt` |
| `maxBcryptCost` | `number`                      | `14`                   | The highest bcrypt cost to check, 4 to 20                       |
| `verifiers`     | `{ matches, verify }[]`       | none                   | Checks for other formats, such as argon2id or PBKDF2            |

The built-in bcrypt check is plain JavaScript. It lets other requests run every 8 ms and checks two
passwords at a time, but it still uses CPU: about 90 ms at cost 10, 320 ms at cost 12 and 1.3 s at
cost 14 on a desktop machine with Node 22. Pass a native `bcrypt` when many users have cost 12 or
more, and check your plan's CPU limit on Cloudflare Workers, where these times may be too long.

`needsRehash` is true for every imported format, so a successful sign-in replaces the hash
with one from `current`.

Stored formats it accepts:

| Format                            | Example start                     |
| --------------------------------- | --------------------------------- |
| bcrypt, cost 4 to `maxBcryptCost` | `$2b$10$`                         |
| Better Auth scrypt, after import  | `$ba-scrypt$<salt hex>:<key hex>` |
| Firebase scrypt, after import     | `$firebase-scrypt$<salt>$<hash>`  |

## `importUsers(auth, users, options?)`

Creates users with their accounts, password hash, phone number, username, role, ban, second factor
and your own fields, as far as the app has the plugin for each. Returns `ImportResult`:

| Field                 | Description                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `created`             | Users created, or that would be created when `dryRun` is true                                 |
| `skipped`             | Who was left out, with a `reason`, below                                                      |
| `failed`              | Users whose write failed, with the `error`; nothing of theirs is kept                         |
| `dropped`             | Everything not carried over for created users: `what` and `why`, never the value              |
| `droppedCounts`       | How often each `what` was dropped, such as `{ 'two-factor': 12 }`                             |
| `withoutPassword`     | Users imported without a usable password hash                                                 |
| `withoutSignInMethod` | Users with no password, no account of a provider you have set up and no verified phone number |
| `missingProviders`    | Provider ids users are linked to that your app has not set up                                 |

Reasons: `invalid-email`, `no-email` (and no phone number or username this app stores),
`duplicate-email`, `duplicate-id`, `exists`, and `banned`. A banned user is only imported when the
`admin` plugin is there to keep them out.

| Option             | Default                    | Description                                                            |
| ------------------ | -------------------------- | ---------------------------------------------------------------------- |
| `dryRun`           | `false`                    | Check and count everything, write nothing                              |
| `mapRole`          | roles as they are          | Turns an old role into yours; `null` imports the user without one      |
| `importTwoFactor`  | none                       | `importTwoFactor` from `@authward/plugins`, to keep authenticator apps |
| `acceptHash`       | none                       | Accepts the hashes your `verifiers` can check                          |
| `maxBcryptCost`    | `14`                       | Costs above it are reported as dropped passwords                       |
| `placeholderEmail` | random, `no-email.invalid` | The address for a user without one                                     |
| `concurrency`      | `5`                        | Users written at the same time, 1 to 50                                |
| `onProgress`       | none                       | Called with `{ done, total }`                                          |

An import that stopped can run again: users who are already there are skipped.

## `ImportedUser`

| Field                                | Description                                                         |
| ------------------------------------ | ------------------------------------------------------------------- |
| `id`                                 | The old id, kept as the new user's id                               |
| `email`, `emailVerified`             | Trimmed and lower-cased; may be missing for a phone or username     |
| `name`, `image`, `createdAt`         | The name is cut at 256 characters                                   |
| `passwordHash`                       | Dropped and reported unless a format above fits                     |
| `accounts`                           | `{ providerId, accountId }[]`, linked sign-in methods               |
| `phoneNumber`, `phoneNumberVerified` | In international form; needs `phoneNumber`                          |
| `username`                           | Needs `username`                                                    |
| `role`, `ban`                        | Need `admin`                                                        |
| `twoFactor`                          | `{ totpSecret?, backupCodes? }`; `{}` for "had one, not exportable" |
| `fields`                             | Values for your own user fields, by name                            |

## `importOrganizations(auth, data, options?)`

Creates organizations with their members, teams and open invitations. It needs the `organization`
plugin. Run it after `importUsers`. Each organization is written in one transaction, and one whose id
already exists is left alone, so an import that stopped can run again.

| Option      | Default           | Description                                                |
| ----------- | ----------------- | ---------------------------------------------------------- |
| `dryRun`    | `false`           | Check and count, write nothing                             |
| `mapRole`   | roles as they are | Turns an old role into yours; `null` leaves the person out |
| `ownerRole` | `owner`           | The role that owns an organization                         |

The result counts the `organizations`, `members`, `invitations` and `teams` created, and lists:

- `dropped`: every organization, member, invitation, team, team member and role left out, and why
- `failed`: organizations whose write failed, with the `error`
- `withoutOwner`: organizations that arrived without an owner. Their first `admin`, if any, became one

## Source mappers

| Function                                                           | Input                                                       |
| ------------------------------------------------------------------ | ----------------------------------------------------------- |
| `fromBetterAuth({ users, accounts, twoFactor?, fields? })`         | Better Auth table rows; `twoFactor` with decrypted secrets  |
| `fromAuthJs({ users, accounts, passwordField? })`                  | Auth.js table rows; `passwordField` defaults to `password`  |
| `fromClerk({ csv?, users? })`                                      | `parseCsv` of Clerk's CSV, and users from its Backend API   |
| `fromSupabase({ users, identities?, mfaFactors? })`                | `auth.users`, `auth.identities` and `auth.mfa_factors` rows |
| `fromFirebase({ users })`                                          | The JSON from `firebase auth:export --format=json`          |
| `fromAuth0({ users, passwordHashes? })`                            | Rows from `parseNdjson` of the Auth0 exports                |
| `betterAuthOrganizations({ organizations, members, ... })`         | Rows of the organization plugin's tables                    |
| `clerkOrganizations({ organizations, memberships, invitations? })` | Clerk Backend API objects                                   |
| `auth0Organizations({ organizations })`                            | Auth0 organizations, each with its `members`                |

What each source can give besides email, name, picture and linked accounts:

| Source      | Phone | Username | Role                     | Ban | Second factor                       |
| ----------- | ----- | -------- | ------------------------ | --- | ----------------------------------- |
| Better Auth | yes   | yes      | yes                      | yes | with decrypted rows                 |
| Auth.js     | no    | no       | a `role` column          | no  | no                                  |
| Clerk       | yes   | yes      | `public_metadata.role`   | yes | when the CSV has `totp_secret`      |
| Supabase    | yes   | no       | `raw_app_meta_data.role` | yes | authenticator secrets in clear text |
| Firebase    | yes   | no       | a `role` custom claim    | yes | only that there was one             |
| Auth0       | yes   | yes      | `app_metadata.role`      | yes | only that there was one             |

Helpers: `parseCsv(text)` (RFC 4180, header row), `parseNdjson(text)` (skips lines that
aren't JSON objects) and `mapProvider(name)`, which maps a provider name to an Authward id
and returns `null` for email and password. Dates may be ISO text, or whole seconds, milliseconds
or microseconds since 1970.

## Lower-level checks

`verifyBcrypt(hash, password)`, `verifyBetterAuth(hash, password)` and
`verifyFirebase(config, salt, hash, password)` check one hash in constant time. `isBcrypt`
and `isBetterAuthHash` test a format.

## Security notes

- Password checks compare in constant time and never log passwords or hashes.
- High bcrypt costs and out-of-range Firebase settings are refused, so a bad row can't be
  used to slow the server down.
- OAuth tokens are never imported.
- While legacy hashes remain, a sign-in for one of those users can take a different time from
  other sign-ins, which hints that the account was imported. The gap closes as users sign in
  and their hashes are upgraded; send the rest a reset email to finish the move sooner.
- Run imports from a trusted script, not from an endpoint: `importUsers` writes users
  directly and skips sign-up hooks such as consent and rate limits.

## Related pages

- [Move your users to Authward](../guides/migrating.md): step-by-step migration guide from Better Auth, Auth.js, Clerk, Supabase, Firebase and Auth0
- [Email and password](email-password.md#password-hashing): scrypt defaults and transparent rehash on sign-in
- [Organizations](organization.md): importing organizations and memberships
