# @authward/ui-core

`@authward/ui-core` holds the behavior of Authward's sign-in and account screens without any markup,
for people who build their own screens. Each flow is a small state machine that works with any
framework.

## Install

It works in browsers, on servers and in React Native, and needs no framework. Your tools need
Node.js 22.18 or later. For ready-made screens, use the package for your framework, such as
[`@authward/react-ui`](https://github.com/MoElsherbiny/Authward/blob/main/packages/react-ui/README.md).
The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/ui-core @authward/client
# or
npm install @authward/ui-core @authward/client
```

## Quick start

`./auth-client` is the file that exports `authClient`. If you don't have one yet, start with the
[`@authward/client` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/client/README.md#quick-start).

```ts
import { signInFlow } from '@authward/ui-core'
import { authClient } from './auth-client'

const flow = signInFlow(authClient)

// Draw the form from the state, every time it changes. `render` is yours.
flow.subscribe((state) => render(state))

// When the form is sent:
await flow.submit()
```

To serve hosted pages such as `/auth/sign-in` and `/auth/account` from one route, ask which page an
address shows. The `next` parameter is checked for you:

```ts
import { resolveAuthPage } from '@authward/ui-core'

const route = resolveAuthPage(location.pathname, location.search) // null when there is none
```

## What's included

- Headless flows for every way to sign in (password, username, social, passkey, magic link, email
  and text codes, single sign-on) with one shared second step, plus sign-up, password reset, account
  settings, sessions, API keys, organizations, consent, sign-out and device approval.
- Validation, send cooldowns with a countdown, a confirmation step that sends the held request again
  (`stepUpGate`), and safe redirect checking (`safeRedirect`).
- `resolveAuthPage(path, search)` works out which hosted page an address shows, on the server or in
  the browser, and `fetchFeatures(client)` asks the server what is turned on.
- English and Arabic built in, French, German, Spanish, and Portuguese from
  `@authward/ui-core/locales/fr` (`de`, `es`, `pt`), and `defineUiLocale` with `missingKeys` for
  your own.
- Shared theme variables (`themeStyle`, `authwardStyles`) and Tailwind CSS v4 integration via
  `@authward/ui-core/tailwind.css`, and the stylesheet as a file, `@authward/ui-core/styles.css`.

## Documentation

- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [The headless core](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#the-headless-core)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
