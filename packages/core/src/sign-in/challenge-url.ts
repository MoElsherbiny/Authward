import { withQuery } from '../http/callback-url'
import type { SignInChallenge } from './types'

/**
 * Where a sign-in that ends in a redirect sends someone who owes a second step: the page they
 * asked for, with `?challenge=` for the method to start with and `methods=` for the others.
 */
export function challengeUrl(target: string, answer: SignInChallenge): string {
  return withQuery(target, { challenge: answer.challenge, methods: answer.methods.join(',') })
}
