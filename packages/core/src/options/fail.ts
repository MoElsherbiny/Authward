import { AuthwardError } from '../domain/errors'

/**
 * Throws the start-up error for one bad option. The message names the option.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function fail(option: string, problem: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `Invalid option "${option}": ${problem}` })
}
