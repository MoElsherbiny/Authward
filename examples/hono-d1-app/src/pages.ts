/** A plain sign-up and sign-in form. Replace it with your own, or with an Authward UI kit. */
export const signInPage = `<!doctype html>
<html lang="en">
  <title>Sign in</title>
  <h1>Sign in</h1>
  <form>
    <p><label>Email <input name="email" type="email" autocomplete="username" required></label></p>
    <p><label>Password <input name="password" type="password" minlength="15" required></label></p>
    <p><label>Name, for a new account <input name="name" autocomplete="name"></label></p>
    <p><label>Company <input name="company" autocomplete="organization"></label></p>
    <button value="sign-in/email">Sign in</button>
    <button value="sign-up/email">Create account</button>
  </form>
  <p role="status"></p>
  <script type="module">
    const status = document.querySelector('[role=status]')
    document.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault()
      const { email, password, name, company } = Object.fromEntries(new FormData(event.target))
      const path = event.submitter.value
      const body = path === 'sign-in/email' ? { email, password } : { email, password, name, company }
      const response = await fetch('/api/auth/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) status.textContent = (await response.json()).message
      else if (path === 'sign-in/email') location.href = '/'
      else status.textContent = 'Open the link in the terminal to confirm your email, then sign in.'
    })
  </script>
</html>`

/** The page for signed-in people. Everything from the database is escaped. */
export function homePage(user: { name: string; company?: unknown }): string {
  const company =
    typeof user.company === 'string' && user.company ? ` from ${escapeHtml(user.company)}` : ''
  return `<!doctype html><html lang="en"><title>Home</title><h1>Hello ${escapeHtml(user.name)}${company}</h1></html>`
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}
