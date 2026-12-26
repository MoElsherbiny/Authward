/**
 * Sign-in with a username and password.
 * @packageDocumentation
 */

export type { ChangeUsernameResult, UsernameEndpoints } from './endpoints'
export { username } from './plugin'
export { RESERVED_USERNAMES } from './reserved'
export type {
  ChangeUsernameBody,
  SignInUsernameBody,
  SignUpUsernameBody,
  UsernameBody,
} from './schemas'
export type { UsernameAvailability, UsernameOptions, UsernameProblem } from './types'
