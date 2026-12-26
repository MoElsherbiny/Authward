# OAuth and social sign-in

Sign in with Google, GitHub, Apple, Microsoft and 26 more [providers](#providers), or any
OAuth 2.0 or OpenID Connect provider through the `genericOAuth` plugin. Every provider uses
the same flow: a single-use state bound to the browser, PKCE S256 unless the provider rules
it out, ID token checks for OpenID providers and tokens encrypted at rest.

```ts
import { createAuth } from '@authward/core'
import { github, google } from '@authward/core/social-providers'

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: adapter,
  socialProviders: [
    google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    github({
      clientId: process.env.GITHUB_CLIENT_ID!,
      clientSecret: process.env.GITHUB_CLIENT_SECRET!,
    }),
  ],
  accountLinking: { trustedProviders: ['google'] },
})
```

Register the [callback URL](#callback-url) at each provider. Then, in the browser, the
[typed client](client.md) follows the redirect for you:

```ts
await authClient.signIn.social({ provider: 'github', callbackURL: '/dashboard' })
```

With `trustedProviders`, a Google sign-in may join an account that already has the same email. Read
[Linking accounts](#linking-accounts) before you add a provider to it.

## Callback URL

Register this redirect URI at each provider, with your app's origin and base path:

```
https://your-app.com/api/auth/callback/{providerId}
```

`{providerId}` is the function's name, such as `github`. For local development, also register
`http://localhost:3000/api/auth/callback/{providerId}` with your own port, where the provider allows it.
Set `redirectURI` on a provider to use a fixed one instead.

### Preview deployments

Vercel, Netlify and Cloudflare give each branch its own address, which can't be registered at a
provider. Let previews use production's callback:

```ts
createAuth({
  baseURL: isPreview ? `https://${process.env.VERCEL_URL}` : 'https://app.example.com',
  oauthProxy: {
    productionURL: 'https://app.example.com',
    secret: process.env.OAUTH_PROXY_SECRET!, // the same on production and previews, and not AUTH_SECRET
    previewOrigins: ['https://*-my-team.vercel.app'],
  },
  socialProviders: [google({ clientId, clientSecret })],
})
```

Set the same `oauthProxy` on both. A preview seals its address into the `state`. Production checks
the seal, that the address is in `previewOrigins`, and that the state was not used before, then
sends the browser on to the preview, which finishes the sign-in. Production never sees a token, and
the code is useless without the PKCE verifier in that browser's cookie for the preview. The preview
needs the provider's client secret, so use a separate OAuth client from production's if previews
run code you don't trust. A provider with its own `redirectURI`, and enterprise SSO, don't use this.

## Endpoints

| Name                | Method and path              | Result                                                   |
| ------------------- | ---------------------------- | -------------------------------------------------------- |
| `signInSocial`      | `POST /sign-in/social`       | `{ url, redirect }`, or a session for ID tokens          |
| `callbackOAuth`     | `GET /callback/:providerId`  | a redirect to `callbackURL`                              |
| `callbackOAuthPost` | `POST /callback/:providerId` | a 303 redirect to the `GET` callback                     |
| `linkSocial`        | `POST /link-social`          | `{ url, redirect }`; needs a fresh session or `password` |
| `listAccounts`      | `GET /list-accounts`         | `[{ id, providerId, accountId, scopes, createdAt }]`     |
| `unlinkAccount`     | `POST /unlink-account`       | `{ success: true }`; needs a fresh session or `password` |
| `getAccessToken`    | server only                  | `{ accessToken, accessTokenExpiresAt, scopes, idToken }` |
| `refreshToken`      | server only                  | the same, always refreshed                               |
| `errorPage`         | `GET /error`                 | a small HTML page for `?error=`                          |

`signInSocial` takes `provider`, `callbackURL`, `errorCallbackURL`, `newUserCallbackURL`,
`scopes`, `loginHint`, `disableRedirect` and `idToken`. Every URL must be relative or on a
trusted origin, or the call fails with `INVALID_CALLBACK_URL` before the user leaves. New users go to
`newUserCallbackURL` after their first sign-in, when it is set. With a plugin
such as two-factor, the browser may land on `callbackURL` with `?challenge=` instead of a session.

## Providers

| Provider       | Function        | Kind   | Email verified when                                |
| -------------- | --------------- | ------ | -------------------------------------------------- |
| Amazon         | `amazon()`      | OAuth  | never                                              |
| Amazon Cognito | `cognito()`     | OpenID | `email_verified` is true                           |
| Apple          | `apple()`       | OpenID | `email_verified` is true                           |
| Asana          | `asana()`       | OpenID | `email_verified` is true                           |
| Atlassian      | `atlassian()`   | OAuth  | never                                              |
| Discord        | `discord()`     | OAuth  | `verified` is true                                 |
| Dropbox        | `dropbox()`     | OpenID | `email_verified` is true                           |
| Facebook       | `facebook()`    | OAuth  | never                                              |
| Figma          | `figma()`       | OAuth  | never                                              |
| GitHub         | `github()`      | OAuth  | `/user/emails` marks the primary email verified    |
| GitLab         | `gitlab()`      | OpenID | `email_verified` is true                           |
| Google         | `google()`      | OpenID | `email_verified` is true                           |
| Hugging Face   | `huggingface()` | OpenID | `email_verified` from userinfo is true             |
| Kakao          | `kakao()`       | OAuth  | `is_email_valid` and `is_email_verified` are true  |
| LINE           | `line()`        | OAuth  | never                                              |
| Linear         | `linear()`      | OAuth  | never                                              |
| LinkedIn       | `linkedin()`    | OpenID | `email_verified` is true                           |
| Microsoft      | `microsoft()`   | OpenID | the `xms_edov` optional claim is true              |
| Notion         | `notion()`      | OAuth  | `person.email_verified` is true                    |
| PayPal         | `paypal()`      | OAuth  | `email_verified` from userinfo is true             |
| Reddit         | `reddit()`      | OAuth  | never; no email is shared                          |
| Roblox         | `roblox()`      | OpenID | `email_verified` is true; `email` is not asked for |
| Salesforce     | `salesforce()`  | OpenID | `email_verified` from userinfo is true             |
| Slack          | `slack()`       | OpenID | `email_verified` is true                           |
| Spotify        | `spotify()`     | OAuth  | never; no email is shared                          |
| TikTok         | `tiktok()`      | OAuth  | never; no email is shared                          |
| Twitch         | `twitch()`      | OpenID | `email_verified` is true                           |
| Vercel         | `vercel()`      | OpenID | `email_verified` from userinfo is true             |
| X              | `x()`           | OAuth  | `confirmed_email` is present                       |
| Zoom           | `zoom()`        | OAuth  | never                                              |

Reddit, Spotify, TikTok and, unless you add its `email` scope, Roblox share no email. A new
user of theirs gets `EMAIL_NOT_FOUND`; signed-in users can still link them.

PKCE is off by default where the provider's docs rule it out: Slack, TikTok, and GitHub with
`baseURL`. `state` and the client secret protect those sign-ins, and at Slack the ID token's
`nonce` too. Set `pkce` on any provider to decide yourself.

Every provider takes `clientId`, `clientSecret`, `scopes`, `disableDefaultScopes`,
`redirectURI`, `authorizationParams`, `disableSignUp`, `audience` and `mapProfileToUser`.
Extras:

- **Google:** `accessType: 'offline'` for a refresh token, `prompt`, and `hd` for a Workspace domain,
  checked in Google's answer on every sign-in (`*` allows any Workspace account).
- **Apple:** pass `key: { teamId, keyId, privateKey }` and Authward signs a five-minute
  client secret for each call. Apple posts the callback as a form; the `POST` callback turns
  it into a `GET` so the state cookie is sent. Apple sends the name only on the first
  sign-in, and Authward keeps it. Add your iOS bundle id to `audience` for native sign-in.
- **Microsoft:** `tenantId` (default `common`). The ID token's issuer must name its own
  tenant, and your tenant when you set one.
  `authority` picks a national cloud, such as `https://login.microsoftonline.us`.
- **GitHub:** `baseURL` for GitHub Enterprise Server.
- **GitLab:** `issuer` for a self-hosted GitLab.
- **LinkedIn:** LinkedIn documents PKCE only for its native endpoint, so sending it here is
  not confirmed against a live app. If the token exchange fails, set `pkce: false`. Then
  `state` and the client secret are the protection, since LinkedIn returns no `nonce`.
- **Facebook:** `version` (default `v26.0`).
- **Cognito:** `domain` and `userPoolId`, both needed.
- **Salesforce:** `loginUrl` for your My Domain or a sandbox, and `issuer` when your
  discovery document names another one.
- **PayPal:** `environment: 'sandbox'` for testing.
- **Dropbox:** `accessType: 'offline'` for a refresh token.
- **Reddit:** `duration: 'permanent'` for a refresh token, and `userAgent`, which Reddit wants
  to be unique to your app.
- **Twitch:** `forceVerify` to ask for approval every time.
- **Discord:** `prompt: 'none'` to skip the consent screen for users who approved before.
- **Zoom, Kakao and Notion:** scopes and the email are set in the provider's console.
- **Vercel:** turn on the `email` and `profile` scopes in your app's settings, or Vercel refuses the
  request. Add the `offline_access` scope for a refresh token.
- **Slack:** `team` to pick a workspace.

## Linking accounts

- A provider account that is already linked signs its user in.
- A new email creates a user, unless the provider has `disableSignUp`.
- An email that already has a user joins it only when the provider is in
  `accountLinking.trustedProviders` and the provider says the email is verified. Otherwise the
  callback fails with `ACCOUNT_NOT_LINKED`, so someone who registers your email at a provider first
  cannot take over your account.
- When such a user had not verified the email in Authward, whoever made that account never proved they
  own the address. So its password, passkeys, API keys, linked providers and sessions are removed first
  (`user.credentials-removed`).
- Signed-in users link more providers with `linkSocial`. The provider must give the same email and
  say it is verified, unless `allowDifferentEmails` is on. Facebook, and Microsoft without the
  `xms_edov` claim, never say so, so linking them needs `allowDifferentEmails`. The callback checks the
  same user is still signed in.
- Linking and unlinking need the current password or a fresh session, and the user is told through
  `sendSecurityNotice` (`account-linked`, `account-unlinked`).
- `unlinkAccount` refuses to remove the last linked account (`LAST_ACCOUNT`). It counts the password and
  providers, but not passkeys.
- After an unlink or an account deletion, Authward asks the provider to end the access it gave,
  where the provider has a way to. A failure is logged and stops nothing.

| Option                                | Default | What it does                                                 |
| ------------------------------------- | ------- | ------------------------------------------------------------ |
| `accountLinking.enabled`              | `true`  | `false` turns linking off, for signed-in users too           |
| `accountLinking.trustedProviders`     | `[]`    | Providers that may join an existing user with the same email |
| `accountLinking.allowDifferentEmails` | `false` | Lets signed-in users link an account with another email      |

## Provider tokens

Access, refresh and ID tokens are encrypted with AES-GCM before they are stored, under a key
derived from your secret. They are never returned by `listAccounts`, and never sent to the browser. To
call the provider's API for the signed-in user, ask for a token on your server:

```ts
const { accessToken } = await auth.api.getAccessToken({
  body: { providerId: 'github' },
  headers: request.headers, // the user's cookies
})
await fetch('https://api.github.com/user/repos', {
  headers: { authorization: `Bearer ${accessToken}` },
})
```

It refreshes a token that runs out within a minute. `auth.api.refreshToken` takes the same input and
always refreshes. Both exist on `auth.api` only, not over HTTP. Pass `accountId` too when the user linked
two accounts of one provider.

- Calls at the same time share one refresh, and a server that loses the race to another uses the
  tokens the other one stored, because many providers accept a refresh token once.
- A sign-in changes only what the provider sent. A plain sign-in with fewer scopes keeps the wider
  token from `linkSocial`.
- `ACCESS_TOKEN_NOT_FOUND` means the account has neither an access nor a refresh token.

## Native and one-tap sign-in

Send the provider's ID token instead of starting a redirect:

```ts
await auth.api.signInSocial({
  body: { provider: 'google', idToken: { token, nonce } },
})
```

The token is checked against the provider's published keys, issuer, audience (the client id
and `audience`), expiry and nonce. Only RS256, ES256 and EdDSA are accepted. Each token signs in
once, so a copy from a log is useless. Stored access and refresh tokens are left as they are.

For Google One Tap in the browser, use the helper. It loads Google's script, makes the nonce, shows
the prompt and signs in:

```ts
import { googleOneTap } from '@authward/client/one-tap'

const result = await googleOneTap(authClient, { clientId: GOOGLE_CLIENT_ID })
if (result.status === 'done') location.assign('/dashboard')
```

`result.status` is `done`, `dismissed`, `skipped` (Google chose not to show it) or `failed` with
the server's `error`. When the user has two-factor on, `done` carries the challenge in `data`. Keep
a normal Google button on the page, because Google often skips the prompt. Pass `scriptNonce` for a
Content Security Policy, and `signal` to close the prompt when the page changes. With
`autoSelect: true`, call `disableOneTapAutoSelect()` on sign-out.

The [prebuilt sign-in screens](ui.md#google-one-tap) do all of this with one setting, `oneTap`.

In the Google Cloud console, add your site to the client's **Authorized JavaScript origins**. If your
site sends a Content Security Policy, allow Google's script and what it loads:

```
script-src https://accounts.google.com/gsi/client;
connect-src https://accounts.google.com/gsi/;
frame-src https://accounts.google.com/gsi/;
style-src https://accounts.google.com/gsi/style;
```

Add these to the sources you already have. When a policy blocks the script, `googleOneTap` throws, and
the prebuilt screens keep showing the normal Google button.

A native app doesn't use One Tap. Use the platform's own Google sign-in, and send the ID token it gives
you as shown above.

## Wallet sign-in

Signing in with an Ethereum wallet (EIP-4361) isn't part of Authward. It would make a good community
plugin: [what it must check](../community/plugin-ideas.md#wallet-sign-in).

## Generic OAuth

The `genericOAuth` plugin adds any other provider:

```ts
import { createAuth } from '@authward/core'
import { genericOAuth } from '@authward/plugins'

export const auth = createAuth({
  database: adapter,
  plugins: [
    genericOAuth({
      config: [
        {
          providerId: 'keycloak',
          clientId,
          clientSecret,
          discoveryUrl: 'https://id.example.com/realms/main',
        },
        {
          providerId: 'corp',
          clientId,
          clientSecret,
          authorizationUrl: 'https://sso.corp.example/authorize',
          tokenUrl: 'https://sso.corp.example/token',
          userInfoUrl: 'https://sso.corp.example/userinfo',
        },
      ],
    }),
  ],
})
```

Sign in with `authClient.signIn.social({ provider: 'keycloak' })`. The callback URL has the same form,
`/api/auth/callback/keycloak`.

With `discoveryUrl`, the endpoints and keys come from the discovery document, which must
use HTTPS (HTTP is allowed on localhost) and whose `issuer` must match. `getUserInfo`
replaces the profile lookup.

### Presets

Presets fill in the discovery URL for common identity providers:

```ts
import { genericOAuth, keycloak, okta } from '@authward/plugins'

plugins: [
  genericOAuth({
    config: [
      okta({ clientId, clientSecret, domain: 'acme.okta.com' }),
      keycloak({ clientId, clientSecret, domain: 'id.example.com', realm: 'main' }),
    ],
  }),
]
```

| Preset          | Needs                                      | Email verified when                       |
| --------------- | ------------------------------------------ | ----------------------------------------- |
| `auth0()`       | `domain`                                   | `email_verified` is true                  |
| `okta()`        | `domain`, optional `authorizationServerId` | `email_verified` is true                  |
| `keycloak()`    | `domain`, `realm`                          | `email_verified` is true                  |
| `entraId()`     | `tenantId`, a GUID                         | the `xms_edov` optional claim is true     |
| `cognitoOidc()` | `userPoolId`                               | `email_verified` is true                  |
| `authentik()`   | `domain`, `application`                    | it is true and `trustEmailVerified` is on |
| `zitadel()`     | `domain`                                   | `email_verified` is true                  |
| `oneLogin()`    | `domain`                                   | `email_verified` is true                  |
| `pingOne()`     | `environmentId`, optional `domain`         | `email_verified` is true                  |

A `domain` must be an HTTPS host without a path or credentials. Set `providerId` and `name`
to use a preset twice or to rename it. authentik said every email was verified before 2025.10,
so its claim is ignored until you set `trustEmailVerified`.

A `genericOAuth` entry also takes `pkce`, `clientIdParam`, `tokenFormat` and `revocationUrl`
for unusual providers, and `isEmailVerified` to decide from the profile whether an email is
verified. Return `true` there only when the provider guarantees it.

## Errors

Callback failures redirect to `errorCallbackURL`, then `callbackURL`, then the built-in
`/error` page, with `?error=state_mismatch` or another code in lower case. See the
[error codes](../reference/errors.md).

The browser only sees the code. The reason is in your log as `Provider sign-in failed`, with the
provider's own error, such as `invalid_client` for a wrong secret or `redirect_uri_mismatch`. Each
failure, SSO included, also emits `sign-in.failed` with `{ method, reason }`.

Each tab has its own state cookie, so sign-ins in two tabs don't break each other. The callback
URLs live in that cookie: when they are too long to fit, the sign-in is refused at the start with
`BAD_REQUEST`. A sign-in has 10 minutes to finish.

## Testing without real credentials

Authward's own tests sign in with every provider against a mock provider that checks client
authentication, the redirect URI, PKCE and single-use codes, and signs ID tokens. They don't sign in at
the real providers. To test your own app, see [Testing your app](../guides/testing-your-app.md).

## Related pages

- [Prebuilt sign-in screens](ui.md)
- [Enterprise SSO](sso.md), for a customer's own identity provider
- [React Native and Expo](expo.md) and [desktop apps](desktop.md), which sign in through the system browser
