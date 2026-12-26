import type { Auth, AuthContext } from '@authward/core'
import { type PlannedUser, planUser } from './checks'
import type {
  DroppedData,
  ImportedUser,
  ImportOptions,
  ImportResult,
  ImportSubject,
  SkipReason,
} from './types'
import { writeUser } from './write-user'

const LOOKUP = 200
const DEFAULT_CONCURRENCY = 5

type Report = {
  created: number
  skipped: (ImportSubject & { reason: SkipReason })[]
  failed: (ImportSubject & { error: string })[]
  dropped: DroppedData[]
  withoutPassword: number
  withoutSignInMethod: ImportSubject[]
  missingProviders: Set<string>
}

/** The values of `field` that some user already has. */
async function taken(
  context: AuthContext,
  field: 'email' | 'id',
  values: readonly string[],
): Promise<Set<string>> {
  if (values.length === 0) return new Set()
  const rows = await context.store.findMany<Record<string, unknown>>('user', {
    where: [{ field, operator: 'in', value: values }],
  })
  return new Set(rows.map((row) => String(row[field])))
}

/** Leaves out users who repeat in the input or already exist, looking them up in batches. */
async function onlyNew(
  context: AuthContext,
  users: readonly PlannedUser[],
  report: Report,
): Promise<PlannedUser[]> {
  const emails = new Set<string>()
  const ids = new Set<string>()
  const fresh = users.filter(({ email, source: { id }, subject }) => {
    const reason: SkipReason | null = emails.has(email)
      ? 'duplicate-email'
      : id && ids.has(id)
        ? 'duplicate-id'
        : null
    emails.add(email)
    if (id) ids.add(id)
    if (reason) report.skipped.push({ ...subject, reason })
    return reason === null
  })
  const out: PlannedUser[] = []
  for (let from = 0; from < fresh.length; from += LOOKUP) {
    const batch = fresh.slice(from, from + LOOKUP)
    const byEmail = await taken(
      context,
      'email',
      batch.map(({ email }) => email),
    )
    const byId = await taken(
      context,
      'id',
      batch.flatMap(({ source: { id } }) => (id ? [id] : [])),
    )
    for (const user of batch) {
      if (byEmail.has(user.email) || (user.source.id && byId.has(user.source.id)))
        report.skipped.push({ ...user.subject, reason: 'exists' })
      else out.push(user)
    }
  }
  return out
}

/** Adds what became of one user to the report. */
function record(
  context: AuthContext,
  user: PlannedUser,
  keptFactor: boolean,
  options: ImportOptions,
  report: Report,
) {
  const { subject, source, values } = user
  const droppedPassword = !keptFactor && user.hash !== null && !options.allowTwoFactorDowngrade
  const hash = droppedPassword ? null : user.hash
  report.created += 1
  report.dropped.push(...user.dropped.map((item) => ({ ...subject, ...item })))
  if (!keptFactor) {
    report.dropped.push({ ...subject, what: 'two-factor', why: 'its secret can’t be read' })
    if (droppedPassword)
      report.dropped.push({
        ...subject,
        what: 'password',
        why: 'two-factor authentication could not be carried over',
      })
  }
  if (!hash) report.withoutPassword += 1
  const configured = context.resolved.socialProviders
  const accounts = source.accounts ?? []
  for (const { providerId } of accounts)
    if (!configured.has(providerId)) report.missingProviders.add(providerId)
  const linked = accounts.some(({ providerId }) => configured.has(providerId))
  if (!(hash || linked || values.phoneNumberVerified)) report.withoutSignInMethod.push(subject)
}

/** Runs work over a list with at most `limit` running at once. */
async function inParallel<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const item = items[next++]
      if (item === undefined) return
      await work(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function countByKind(dropped: readonly DroppedData[]): ImportResult['droppedCounts'] {
  const counts: Partial<Record<DroppedData['what'], number>> = {}
  for (const { what } of dropped) counts[what] = (counts[what] ?? 0) + 1
  return counts
}

/**
 * Creates users from another auth system, with their linked sign-in methods, password hashes,
 * phone number, username, role, ban and second factor, as far as this app has the plugin for
 * each. The result lists everything that was not carried over. Users whose email or id already
 * exists are skipped, never overwritten, so an import that stopped can simply run again. OAuth
 * tokens are not imported: users get fresh ones the next time they sign in with that provider.
 * Pair it with {@link legacyPasswords} so imported passwords keep working.
 * @example
 * const result = await importUsers(auth, fromSupabase(rows), { dryRun: true })
 */
export async function importUsers(
  auth: Pick<Auth, '$context'>,
  users: readonly ImportedUser[],
  options: ImportOptions = {},
): Promise<ImportResult> {
  const context = await auth.$context
  const report: Report = {
    created: 0,
    skipped: [],
    failed: [],
    dropped: [],
    withoutPassword: 0,
    withoutSignInMethod: [],
    missingProviders: new Set(),
  }
  const planned: PlannedUser[] = []
  for (const user of users) {
    const plan = planUser(context, user, options)
    if ('user' in plan) planned.push(plan.user)
    else report.skipped.push({ ...plan.subject, reason: plan.reason })
  }
  const fresh = await onlyNew(context, planned, report)
  let done = users.length - fresh.length
  const rawConcurrency = options.concurrency
  const concurrency =
    typeof rawConcurrency === 'number' && Number.isFinite(rawConcurrency)
      ? Math.min(Math.max(Math.trunc(rawConcurrency), 1), 50)
      : DEFAULT_CONCURRENCY
  if (users.length > 0 && fresh.length === 0) {
    options.onProgress?.({ done: users.length, total: users.length })
  }
  await inParallel(fresh, concurrency, async (user) => {
    try {
      const kept = options.dryRun ? true : await writeUser(context, user, options)
      record(context, user, kept, options, report)
    } catch (error) {
      report.failed.push({ ...user.subject, error: messageOf(error) })
    }
    done += 1
    options.onProgress?.({ done, total: users.length })
  })
  const { created, skipped, failed, dropped, missingProviders } = report
  if (!options.dryRun && created > 0)
    context.logger.info('Imported users', {
      created,
      skipped: skipped.length,
      failed: failed.length,
      dropped: dropped.length,
    })
  return {
    ...report,
    droppedCounts: countByKind(dropped),
    missingProviders: [...missingProviders].sort(),
  }
}
