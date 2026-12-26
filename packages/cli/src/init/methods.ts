import { CliError } from '../io'
import type { Answers } from './options'

/** Supported initial sign-in methods. Passkeys are enrolled after initial authentication. */
export const METHODS: readonly { value: string; label: string }[] = [
  { value: 'password', label: 'Email and password' },
  { value: 'google', label: 'Google' },
  { value: 'github', label: 'GitHub' },
  { value: 'google,github', label: 'Google and GitHub' },
  { value: 'password,google', label: 'Password and Google' },
  { value: 'password,github', label: 'Password and GitHub' },
  { value: 'password,google,github', label: 'Password, Google and GitHub' },
]

/** Parse a nonempty allowlisted list before generating imports. */
export function parseMethods(input: string): string[] {
  const selected = input.split(',')
  if (selected.some((m) => !['password', 'google', 'github'].includes(m)))
    throw new CliError('Use password, google or github for --methods.')
  return [...new Set(selected)]
}

/** The social providers among the chosen methods. */
export function socialProviders(answers: Answers): string[] {
  return answers.methods.filter((method) => method !== 'password')
}

/** The environment variables the chosen social providers read. */
export function socialKeys(answers: Answers): string[] {
  return socialProviders(answers).flatMap((name) => [
    `${name.toUpperCase()}_CLIENT_ID`,
    `${name.toUpperCase()}_CLIENT_SECRET`,
  ])
}
