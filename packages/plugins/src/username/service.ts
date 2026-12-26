import { type AuthContext, AuthwardError, hashToken, type User } from '@authward/core'
import { pluginError } from '../shared/errors'
import { RESERVED_USERNAMES } from './reserved'
import type { ResolvedUsername, UsernameOptions, UsernameProblem } from './types'

const PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/
const HOLD = 'username-hold'
const DAY_MS = 86_400_000
/** Short hold (10 minutes) for a hidden email conflict: hides enumeration without enabling 30-day squatting. */
const HIDDEN_CONFLICT_MS = 600_000

/** A user row with the columns this plugin adds. */
export type UsernameUser = User & {
  readonly username?: string | null
  readonly displayUsername?: string | null
}

const invalid = (message: string): AuthwardError =>
  new AuthwardError('INVALID_OPTIONS', { message: `Invalid option username.${message}` })

const wholeNumber = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max

/** `ad.min` and `a_d_m_i_n` are read as `admin`. */
const squash = (name: string): string => name.replace(/[._-]/g, '')

/** Fills in defaults and checks the options. */
export function resolveUsername(options: UsernameOptions): ResolvedUsername {
  const minLength = options.minLength ?? 3
  const maxLength = options.maxLength ?? 30
  const releaseAfterDays = options.releaseAfterDays ?? 30
  if (!wholeNumber(minLength, 1, 64)) throw invalid('minLength: use a whole number from 1 to 64.')
  if (!wholeNumber(maxLength, minLength, 64))
    throw invalid('maxLength: use a whole number from minLength to 64.')
  if (!wholeNumber(releaseAfterDays, 0, 3650))
    throw invalid('releaseAfterDays: use whole days from 0 to 3650.')
  if (options.pattern?.global || options.pattern?.sticky)
    throw invalid(
      'pattern: leave out the g and y flags, which make a match depend on the last one.',
    )
  const normalize =
    options.normalize ?? ((name: string) => name.normalize('NFKC').trim().toLowerCase())
  const builtIn = options.builtInReserved === false ? [] : RESERVED_USERNAMES
  return {
    minLength,
    maxLength,
    pattern: options.pattern ?? PATTERN,
    normalize,
    reserved: new Set([...builtIn, ...(options.reserved ?? [])].map((n) => squash(normalize(n)))),
    validate: options.validate,
    availability: options.availability ?? true,
    disableSignUp: options.disableSignUp === true,
    emailOptional: options.emailOptional === true,
    releaseAfterDays,
  }
}

/** Finds a user by username, however it is spelled. */
export function findUserByUsername(
  context: AuthContext,
  settings: ResolvedUsername,
  username: string,
): Promise<(UsernameUser & Record<string, unknown>) | null> {
  const value = settings.normalize(username)
  return context.store.findOne('user', [{ field: 'username', value }])
}

/** Checks the shape and the reserved names. The name is already normalized. */
async function shapeProblem(
  settings: ResolvedUsername,
  name: string,
): Promise<UsernameProblem | null> {
  const length = [...name].length
  if (length < settings.minLength || length > settings.maxLength) return 'invalid'
  if (/[@\s\p{C}]/u.test(name) || !settings.pattern.test(name)) return 'invalid'
  if (settings.reserved.has(squash(name))) return 'reserved'
  return settings.validate && !(await settings.validate(name)) ? 'invalid' : null
}

const holdIdentifier = (name: string, holder: string): string =>
  `${HOLD}:${encodeURIComponent(name)}:${holder}`

/** Whether someone other than `userId` is keeping the name. */
async function isHeld(context: AuthContext, name: string, userId: string | null): Promise<boolean> {
  const rows = await context.store.findMany<{ identifier: string; expiresAt: Date }>(
    'verification',
    {
      where: [
        { field: 'identifier', operator: 'starts_with', value: holdIdentifier(name, '') },
        { field: 'expiresAt', operator: 'gt', value: context.now() },
      ],
      limit: 20,
    },
  )
  return rows.some((row) => userId === null || row.identifier !== holdIdentifier(name, userId))
}

/**
 * Keeps a name from others for a duration. `holder` may take it back. Used for `releaseAfterDays`
 * when an authenticated user changes their name, and briefly (`HIDDEN_CONFLICT_MS`) when a
 * sign-up quietly failed because its email was taken so checking availability does not reveal
 * the account without letting unauthenticated callers squat names for 30 days.
 */
export async function holdName(
  context: AuthContext,
  name: string,
  holder: string | null,
  days?: number,
): Promise<void> {
  const ttlMs = days !== undefined ? days * DAY_MS : HIDDEN_CONFLICT_MS
  if (ttlMs <= 0) return
  await context.store.create('verification', {
    identifier: holdIdentifier(name, holder ?? 'nobody'),
    // Fills the unique column. Nothing can redeem it.
    valueHash: await hashToken(crypto.randomUUID()),
    expiresAt: new Date(context.now().getTime() + ttlMs),
  })
}

/**
 * Says why a name can't be used, or `null` when it can.
 * @param userId the signed-in user who wants it, whose own name and holds don't count
 */
export async function usernameProblem(
  context: AuthContext,
  settings: ResolvedUsername,
  username: string,
  userId: string | null = null,
): Promise<UsernameProblem | null> {
  const name = settings.normalize(username)
  const problem = await shapeProblem(settings, name)
  if (problem) return problem
  const owner = await findUserByUsername(context, settings, name)
  if (owner && owner.id !== userId) return 'taken'
  return (await isHeld(context, name, userId)) ? 'taken' : null
}

/**
 * Checks a name and returns the columns to store.
 * @throws AuthwardError INVALID_USERNAME or USERNAME_TAKEN
 */
export async function claimUsername(
  context: AuthContext,
  settings: ResolvedUsername,
  username: string,
  userId: string | null = null,
): Promise<{ username: string; displayUsername: string }> {
  const problem = await usernameProblem(context, settings, username, userId)
  if (problem === 'taken') throw pluginError('USERNAME_TAKEN')
  if (problem) throw pluginError('INVALID_USERNAME')
  return {
    username: settings.normalize(username),
    displayUsername: username.normalize('NFKC').trim(),
  }
}
