import { AuthwardError } from '@authward/core'
import type { AuthBridge } from './bridge'
import { BAN_LENGTHS } from './pages/user-detail'

/** Where to go and what to say once an action is done. */
export interface ActionResult {
  readonly location: string
  readonly done?: string | undefined
  readonly error?: string | undefined
}

type Call = { readonly path: string; readonly body: Record<string, unknown> }
type Plan = Call | { readonly error: string }

const DEFAULT_MAX_BODY_SIZE = 1_048_576
const LENGTHS = new Set(BAN_LENGTHS.map(([seconds]) => seconds))

async function readStreamText(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<string> {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new AuthwardError('PAYLOAD_TOO_LARGE')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

/**
 * Reads a URL-encoded form body within `maxBodySize` bytes, or returns `null` when the
 * content type is not `application/x-www-form-urlencoded`.
 * @throws AuthwardError PAYLOAD_TOO_LARGE when the body exceeds `maxBodySize`
 */
export async function readForm(
  request: Request,
  maxBodySize: number = DEFAULT_MAX_BODY_SIZE,
): Promise<URLSearchParams | null> {
  const type = request.headers.get('content-type') ?? ''
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) return null
  const rawLength = request.headers.get('content-length')
  if (rawLength !== null && rawLength.trim() !== '') {
    const declared = Number(rawLength)
    if (Number.isFinite(declared) && declared > maxBodySize) {
      throw new AuthwardError('PAYLOAD_TOO_LARGE')
    }
  }
  if (!request.body) return new URLSearchParams()
  const text = await readStreamText(request.body, maxBodySize)
  return new URLSearchParams(text)
}

function field(form: URLSearchParams, name: string, max: number): string | undefined {
  const value = form.get(name)?.trim()
  return value && value.length <= max ? value : undefined
}

function banPlan(form: URLSearchParams, userId: string): Plan {
  const length = Number(form.get('length') ?? 0)
  if (!LENGTHS.has(length)) return { error: 'VALIDATION_ERROR' }
  const reason = field(form, 'reason', 500)
  return {
    path: '/admin/ban-user',
    body: {
      userId,
      ...(reason ? { banReason: reason } : {}),
      ...(length > 0 ? { banExpiresIn: length } : {}),
    },
  }
}

/** The admin route and body for a user action, after checking every field. */
function userPlan(name: string, form: URLSearchParams, userId: string): Plan {
  switch (name) {
    case 'ban':
      return banPlan(form, userId)
    case 'unban':
      return { path: '/admin/unban-user', body: { userId } }
    case 'set-role': {
      const role = field(form, 'role', 200)
      return role
        ? { path: '/admin/set-role', body: { userId, role } }
        : { error: 'VALIDATION_ERROR' }
    }
    case 'revoke-sessions':
      return { path: '/admin/revoke-user-sessions', body: { userId } }
    case 'revoke-session': {
      const sessionId = field(form, 'sessionId', 255)
      return sessionId
        ? { path: '/admin/revoke-user-session', body: { userId, sessionId } }
        : { error: 'VALIDATION_ERROR' }
    }
    default:
      return { error: 'NOT_FOUND' }
  }
}

const DONE: Readonly<Record<string, string>> = {
  ban: 'banned',
  unban: 'unbanned',
  'set-role': 'role-set',
  'revoke-sessions': 'sessions-revoked',
  'revoke-session': 'session-revoked',
}

/** Removes a user once the typed email matches theirs, so one stray click deletes nothing. */
async function removeUser(
  bridge: AuthBridge,
  base: string,
  userId: string,
  form: URLSearchParams,
): Promise<ActionResult> {
  const back = `${base}/users/${encodeURIComponent(userId)}`
  const user = await bridge.get<{ email: string }>('/admin/get-user', { userId })
  if (!user.data) return { location: back, error: user.code ?? 'ADMIN_USER_NOT_FOUND' }
  const typed = field(form, 'confirm', 255)?.toLowerCase()
  if (typed !== user.data.email.toLowerCase())
    return { location: back, error: 'CONFIRMATION_MISMATCH' }
  const answer = await bridge.post('/admin/remove-user', { userId })
  return answer.status === 200
    ? { location: `${base}/users`, done: 'removed' }
    : { location: back, error: answer.code }
}

/**
 * Runs one dashboard action through Authward's admin routes, so the admin plugin checks
 * the permission and writes the audit event. The caller has already checked the session,
 * the origin and the form token.
 */
export async function runUserAction(
  bridge: AuthBridge,
  base: string,
  name: string,
  form: URLSearchParams,
): Promise<ActionResult> {
  const userId = field(form, 'userId', 255)
  if (!userId) return { location: `${base}/users`, error: 'VALIDATION_ERROR' }
  if (name === 'remove-user') return removeUser(bridge, base, userId, form)
  const back = `${base}/users/${encodeURIComponent(userId)}`
  const plan = userPlan(name, form, userId)
  if ('error' in plan) return { location: back, error: plan.error }
  const answer = await bridge.post(plan.path, plan.body)
  return answer.status === 200
    ? { location: back, done: DONE[name] }
    : { location: back, error: answer.code }
}

/** Confirms a second factor for this session through the two-factor plugin. */
export async function runStepUp(
  bridge: AuthBridge,
  base: string,
  form: URLSearchParams,
): Promise<ActionResult> {
  const code = field(form, 'code', 32)
  if (!code) return { location: base, error: 'VALIDATION_ERROR' }
  const answer = await bridge.post('/two-factor/step-up', { code: code.replace(/\s+/g, '') })
  return answer.status === 200
    ? { location: base, done: 'stepped-up' }
    : { location: base, error: answer.code }
}

/** Builds the redirect target with a fixed `done` or `error` code. */
export function resultURL(result: ActionResult): string {
  const params = new URLSearchParams()
  if (result.done) params.set('done', result.done)
  else if (result.error)
    params.set('error', /^[A-Z_]{1,64}$/.test(result.error) ? result.error : 'FAILED')
  const query = params.toString()
  return query ? `${result.location}?${query}` : result.location
}
