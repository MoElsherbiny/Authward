import type { Admin } from '../guard'
import { html, type SafeHtml } from '../html'
import { tokenField } from '../layout'
import { noticeFor } from '../notices'

function gate(body: SafeHtml): SafeHtml {
  return html`<main class="gate">${body}</main>`
}

function card(title: string, text: string, extra: SafeHtml | '' = ''): SafeHtml {
  return html`<div class="card"><h1>${title}</h1><p class="sub">${text}</p>${extra}</div>`
}

/** For a visitor with no session. */
export function signedOutPage(signInURL: string): SafeHtml {
  return gate(
    card(
      'Sign in to continue',
      'The admin dashboard needs an admin account.',
      html`<form method="get" action="${signInURL}"><button class="btn primary" type="submit">Sign in</button></form>`,
    ),
  )
}

/** For a signed-in user without admin permissions. Says nothing about what is inside. */
export function forbiddenPage(): SafeHtml {
  return gate(
    card('No access', 'Your account cannot open the admin dashboard. Ask an admin if you need it.'),
  )
}

/** For a path that is not a dashboard page. */
export function notFoundPage(base: string): SafeHtml {
  return gate(
    card(
      'Page not found',
      'That page is not part of the dashboard.',
      html`<form method="get" action="${base}"><button class="btn" type="submit">Go to the overview</button></form>`,
    ),
  )
}

/** Asks the admin to confirm it is them with a second factor before showing anything. */
export function stepUpPage(input: {
  base: string
  admin: Admin
  twoFactor: boolean
  url: URL
}): SafeHtml {
  if (!input.twoFactor)
    return gate(
      card(
        'Turn on two-factor first',
        'The admin dashboard asks for a second factor. Turn on two-factor sign-in for your account, then come back.',
      ),
    )
  return gate(
    html`${noticeFor(input.url)}${card(
      'Confirm it is you',
      `Enter the code from your authenticator app or a backup code for ${input.admin.email}.`,
      html`<form method="post" action="${input.base}/actions/step-up">${tokenField(input.admin)}
<label for="code">Code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="32" required autofocus>
<button class="btn primary" type="submit">Continue</button></form>`,
    )}`,
  )
}
