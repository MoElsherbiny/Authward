# Passkeys

`@authward/passkey` adds passkeys (WebAuthn): sign-in with a face, a fingerprint, a PIN or a
security key. A passkey can be the whole sign-in, the second factor after a password, or the proof
for a step-up check.

```bash
pnpm add @authward/passkey
```

```ts
import { createAuth } from '@authward/core'
import { passkey } from '@authward/passkey'

export const auth = createAuth({
  // ...
  plugins: [passkey({ rpID: 'example.com', rpName: 'Acme' })],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds a `passkey` table.

`rpID` is the domain passkeys belong to. They work on it and its subdomains, and elsewhere only
through [`relatedOrigins`](#several-domains), so choose it before people make passkeys. Use
`localhost` while you develop.

## Options

| Option                   | Default                                   | What it does                                  |
| ------------------------ | ----------------------------------------- | --------------------------------------------- |
| `rpID`                   | host of `baseURL`                         | The domain passkeys belong to                 |
| `rpName`                 | `appName`                                 | The name the browser prompt shows             |
| `origin`                 | auth origin and `trustedOrigins`          | Origins allowed, including Android app hashes |
| `authenticatorSelection` | discoverable, user verification preferred | Which authenticators to ask for               |
| `attestation`            | `none`                                    | Ask for the authenticator's make and model    |
| `allowedAaguids`         | any                                       | The only authenticator models allowed         |
| `attestationRoots`       | Apple and Android                         | Root certificates that prove a model          |
| `verifyAttestation`      | none                                      | Your own check of a new authenticator         |
| `relatedOrigins`         | none                                      | Your other sites that share these passkeys    |
| `signUp`                 | off                                       | Sign-up with an email link and a passkey      |
| `timeout`                | 60000                                     | Milliseconds the browser prompt waits         |
| `challengeExpiresIn`     | 300 seconds                               | How long a prompt's challenge works           |
| `maxPasskeys`            | 20                                        | Most passkeys per user                        |

## In the browser

```ts
import { createAuthClient } from '@authward/client'
import { addPasskey, passkeyClient, signInWithPasskey } from '@authward/passkey/client'
import type { auth } from './auth'

const authClient = createAuthClient<typeof auth>({ plugins: [passkeyClient()] })

await addPasskey(authClient, { name: 'MacBook' }) // signed in: register a passkey
await signInWithPasskey(authClient) // sign in with no email or password
await signInWithPasskey(authClient, { autoFill: true }) // passkeys in the email field's autofill
await signInWithPasskey(authClient, { use: 'two-factor' }) // pass a two-factor challenge
await signInWithPasskey(authClient, { use: 'step-up' }) // confirm before a sensitive change
```

The helpers run the browser prompt and return `{ data, error }`; they never throw. A closed or
failed prompt returns the code `PASSKEY_PROMPT_FAILED` with status `0`.

For autofill, call `signInWithPasskey` when the page opens and give the email input
`autocomplete="username webauthn"`. Autofill waits for as long as the page is open: it gets a new
challenge before each one ends. In a single-page app, pass `signal` from an `AbortController` and
abort it when the user leaves the page.

### Add one automatically

```ts
await authClient.signIn.email({ email, password })
void addPasskey(authClient, { automatic: true })
```

Right after a password sign-in, the browser can add a passkey with no prompt, if the user's password
manager agrees (conditional create). An error means it chose not to, so ignore it.

### Keep password managers up to date

```ts
import { removePasskey, syncPasskeys } from '@authward/passkey/client'

await removePasskey(authClient, { id }) // removes it here and in the password manager
await syncPasskeys(authClient) // after sign-in, or after a name or email change
```

These use the browser's Signal API and do nothing where it is missing. When a sign-in fails with
`PASSKEY_NOT_FOUND`, `signInWithPasskey` tells the password manager to stop offering that passkey.

## Sign up with a passkey

```ts
passkey({
  signUp: {
    url: '/finish-sign-up', // a page of your app
    sendLink: ({ email, url, existingUser }) =>
      existingUser ? sendEmail(email, 'You already have an account') : sendEmail(email, url),
  },
})
```

```ts
import { signUpWithPasskey } from '@authward/passkey/client'

await authClient.passkey.requestSignUp({ email, name }) // always answers { status: true }
// on /finish-sign-up?token=…, from a button:
await signUpWithPasskey(authClient, { token })
```

The link proves the email, then the passkey is made, and only then is the account created. The link
works once, for 30 minutes (`expiresIn`), and an address gets ten an hour at most.

## Several domains

Set `rpID` to one domain and list the others in `relatedOrigins`. Add them to `trustedOrigins` too
when they call the auth server. Browsers read the list from the `rpID` domain, so serve it there:

```ts
// https://example.com/.well-known/webauthn
export const GET = async () => Response.json(await auth.api.passkeyRelatedOrigins())
```

## Allow only some authenticators

```ts
passkey({
  attestation: 'direct',
  allowedAaguids: ['cb69481e-8ff7-4039-93ec-0a2729a154a8'],
  attestationRoots: { packed: [yubicoRootPem] },
})
```

A model counts only when a certificate chain that ends at a known root proves it. Most synced passkeys
prove nothing and are refused, so use this for company security keys. `verifyAttestation` gets the
model, the format and whether it is `trusted`, for rules of your own. The format is stored as
`attestationFormat`. Refused authenticators get `PASSKEY_NOT_ALLOWED`.

## Manage passkeys

```ts
const { data } = await authClient.passkey.listUserPasskeys()
await authClient.passkey.updatePasskey({ id, name: 'Work laptop' })
await authClient.passkey.deletePasskey({ id })
```

Prefer [`removePasskey`](#keep-password-managers-up-to-date) to `deletePasskey` in a browser: it also
tells the password manager.

## Second factor and step-up

With the [twoFactor](plugins.md#twofactor) plugin on, a user with a passkey is offered
`passkey` in a challenge's `methods`. Adding or removing a passkey needs a sign-in within
`session.freshAge` (`SESSION_NOT_FRESH`), or a recent second factor when two-factor is on
(`STEP_UP_REQUIRED`). A passkey added in the current session can't be used for step-up until the
next sign-in. With `twoFactor({ stepUp: true })`, a passkey prompt
counts as a step-up proof too.

## Security

- Each challenge is stored hashed, works once and expires. Tabs and prompts don't end each other's.
- With `authenticatorSelection: { userVerification: 'required' }` the server refuses answers without a
  PIN, face or fingerprint check. A step-up always needs that check. A passkey added automatically is
  the exception: it is checked in full when it is first used.
- The signature counter is checked, so a cloned authenticator is refused.
- Sign-in still runs the sign-in checks, so risk checks and audit logs see it.
- A passkey checked with the user's PIN, face or fingerprint counts as both factors, so
  two-factor doesn't ask again. Without that check, two-factor still asks.

## Error codes and server names

Error codes: `PASSKEY_NOT_FOUND` (404), `PASSKEY_VERIFICATION_FAILED` (400),
`PASSKEY_CHALLENGE_EXPIRED` (400), `TOO_MANY_PASSKEYS` (400), `PASSKEY_NOT_ALLOWED` (403) and
`STEP_UP_REQUIRED` (403).

Server names: `generatePasskeyRegistrationOptions`, `verifyPasskeyRegistration`, `signInPasskey`,
`requestPasskeySignUp`, `passkeySignUpOptions`, `signUpPasskey`, `passkeySignalData`,
`passkeyRelatedOrigins`, `listPasskeys`, `updatePasskey`, `deletePasskey`, `verifyPasskeyTwoFactor`
and `verifyPasskeyStepUp`.

## Related pages

- [Prebuilt UI](ui.md#what-the-server-has-on): wiring `passkey` actions into `AuthUIProvider`
- [Plugins and rate limits](plugins.md#twofactor): using passkeys for two-factor and step-up
- [React Native and Expo](expo.md): native passkeys with `rpID` domain association
