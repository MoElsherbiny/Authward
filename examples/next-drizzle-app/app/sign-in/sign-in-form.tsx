'use client'

import { type FormEvent, useState } from 'react'
import { authClient } from '../../lib/auth-client'

/** A plain sign-up and sign-in form. Swap it for the screens of @authward/react-ui if you like. */
export function SignInForm() {
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '')
    const credentials = { email: text('email'), password: text('password') }
    const button = (event.nativeEvent as SubmitEvent).submitter
    if (button instanceof HTMLButtonElement && button.value === 'sign-up') {
      const account = { ...credentials, name: text('name'), company: text('company') }
      const { error } = await authClient.signUp.email(account)
      setMessage(
        error?.message ?? 'Open the link in the terminal to confirm your email, then sign in.',
      )
      return
    }
    const { error } = await authClient.signIn.email(credentials)
    if (error) setMessage(error.message)
    else window.location.assign('/')
  }

  return (
    <form onSubmit={submit}>
      <p>
        <label>
          Email <input name="email" type="email" autoComplete="username" required />
        </label>
      </p>
      <p>
        <label>
          Password <input name="password" type="password" minLength={15} required />
        </label>
      </p>
      <p>
        <label>
          Name, for a new account <input name="name" autoComplete="name" />
        </label>
      </p>
      <p>
        <label>
          Company <input name="company" autoComplete="organization" />
        </label>
      </p>
      <button type="submit" value="sign-in">
        Sign in
      </button>{' '}
      <button type="submit" value="sign-up">
        Create account
      </button>
      <p role="status">{message}</p>
    </form>
  )
}
