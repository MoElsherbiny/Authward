/** The routes that make an account with a password. A plugin that acts on sign-up acts on both. */
export const SIGN_UP_PATHS: ReadonlySet<string> = new Set(['/sign-up/email', '/sign-up/username'])
