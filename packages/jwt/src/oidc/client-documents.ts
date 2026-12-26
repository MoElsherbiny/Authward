import {
  type AuthContext,
  AuthwardError,
  checkHost,
  defaultResolveHost,
  isAuthwardError,
  isPublicHttpsUrl,
} from '@authward/core'
import type { JSONWebKeySet } from 'jose'
import { allowOutboundFetch, readNegative, rememberNegative } from './client-document-cache'
import { parsePublicJwks, readClientDocument } from './client-document-fields'
import type { ClientDocumentRow, OidcClientRow } from './rows'
import { CLIENT_DOCUMENTS } from './schema'
import type { ResolvedOidc } from './types'

/** The draft recommends reading at most 5 kilobytes. */
const MAX_BYTES = 5 * 1024
// Id columns hold 255 characters on some databases.
const MAX_URL = 255
const TIMEOUT = 5000
/** Cache times are kept between these, in seconds, whatever the headers say. */
const SHORTEST = 300
const LONGEST = 86_400

/** Whether a client id is the URL of a metadata document. Generated ids never are. */
export function isDocumentId(clientId: string): boolean {
  return clientId.startsWith('https://')
}

/**
 * Whether a client id URL has the one form the draft allows: https, a path, and no user info,
 * fragment, query or dot segments. It is never normalised: what is compared is what was sent.
 */
function isValidId(clientId: string, hosts: readonly string[] | null): boolean {
  if (clientId.length > MAX_URL || /[?#\s\\]/.test(clientId)) return false
  if (!isPublicHttpsUrl(clientId, hosts)) return false
  const url = new URL(clientId)
  return url.pathname !== '/' && url.href === clientId
}

/** Refuses with 503, for a failure that may be over when the client tries again. */
function unavailable(cause?: unknown): AuthwardError {
  return new AuthwardError('CLIENT_METADATA_UNAVAILABLE', {
    status: 503,
    message: 'The client metadata document could not be fetched.',
    cause,
  })
}

async function readLimited(response: Response): Promise<string | null> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  for (let size = 0; ; ) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** Seconds the answer may be reused, from `Cache-Control`, within the limits above. */
function lifetimeOf(headers: Headers): number {
  const control = headers.get('cache-control') ?? ''
  if (/\bno-(store|cache)\b/i.test(control)) return SHORTEST
  const age = Number(/\bmax-age=(\d{1,9})\b/i.exec(control)?.[1] ?? SHORTEST)
  return Math.min(Math.max(age, SHORTEST), LONGEST)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

/**
 * Fetches a small JSON document from a public address. Redirects are never followed, so a
 * public URL can't bounce the server to a private one, and no cookies or details are sent.
 * @returns `null` for an answer that is not such a document
 * @throws AuthwardError with status 503 when the address can't be reached or is rate-limited
 */
async function fetchPublicJson(
  context: AuthContext,
  settings: ResolvedOidc,
  url: string,
): Promise<{ body: unknown; lifetime: number } | null> {
  const { fetch } = context.resolved
  const resolve =
    settings.resolveHost === undefined ? defaultResolveHost(fetch) : settings.resolveHost
  const host = await checkHost(url, resolve)
  if (host === 'private') return null
  if (host === 'failed') throw unavailable()
  if (!allowOutboundFetch(context, url)) throw unavailable()
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (response.status >= 500 || response.status === 429) throw unavailable()
    if (response.status !== 200) return null
    const text = await readLimited(response)
    if (text === null) return null
    return { body: parseJson(text), lifetime: lifetimeOf(response.headers) }
  } catch (error) {
    throw isAuthwardError(error) ? error : unavailable(error)
  }
}

async function keysOf(
  context: AuthContext,
  settings: ResolvedOidc,
  source: JSONWebKeySet | string | null,
): Promise<JSONWebKeySet | null | undefined> {
  if (typeof source !== 'string') return source
  if (!isPublicHttpsUrl(source, settings.documentHosts)) return undefined
  const found = (await fetchPublicJson(context, settings, source))?.body
  return parsePublicJwks(found) ?? undefined
}

async function fetchDocument(
  context: AuthContext,
  settings: ResolvedOidc,
  clientId: string,
  allowed: ReadonlySet<string>,
): Promise<ClientDocumentRow | null> {
  const answer = await fetchPublicJson(context, settings, clientId)
  const fields = answer && readClientDocument(answer.body, clientId, allowed, settings.appSchemes)
  if (!fields) return null
  const jwks = await keysOf(context, settings, fields.keys)
  if (jwks === undefined) return null
  const now = context.now()
  return {
    id: clientId,
    clientId,
    name: fields.name,
    redirectURIs: fields.redirectURIs,
    scopes: fields.scopes,
    jwks,
    expiresAt: new Date(now.getTime() + answer.lifetime * 1000),
    createdAt: now,
  }
}

/** Keeps the copy for every server of the app. Copies that ran out go at the same time. */
async function remember(context: AuthContext, document: ClientDocumentRow): Promise<void> {
  const { id: _, ...row } = document
  const { store } = context
  await store.deleteMany(CLIENT_DOCUMENTS, [
    { field: 'expiresAt', value: context.now(), operator: 'lt' },
  ])
  try {
    await store.create(CLIENT_DOCUMENTS, row)
  } catch (error) {
    // Another request stored it first.
    if (!(isAuthwardError(error) && error.code === 'CONFLICT')) throw error
  }
}

function toClient(document: ClientDocumentRow): OidcClientRow {
  return {
    ...document,
    secretHash: null,
    skipConsent: false,
    origin: 'metadata',
    disabled: false,
    expiresAt: null,
  }
}

/**
 * The client described by the metadata document at its id
 * (draft-ietf-oauth-client-id-metadata-document), or `null` when these are off, the host is
 * not allowed or the document is not valid. Failed lookups are negatively cached briefly.
 * @throws AuthwardError with status 503 when the document can't be reached now
 */
export async function documentClient(
  context: AuthContext,
  settings: ResolvedOidc,
  clientId: string,
): Promise<OidcClientRow | null> {
  const allowed = settings.documentScopes
  if (!allowed || !isValidId(clientId, settings.documentHosts)) return null
  const stored = await context.store.findOne<ClientDocumentRow>(CLIENT_DOCUMENTS, [
    { field: 'clientId', value: clientId },
  ])
  if (stored && stored.expiresAt > context.now()) {
    // Scopes taken off the option since the copy was made no longer count.
    const scopes = stored.scopes.filter((scope) => allowed.has(scope))
    return toClient({ ...stored, scopes })
  }
  const cachedFailure = readNegative(context, clientId)
  if (cachedFailure === 'invalid') return null
  if (cachedFailure === 'unavailable') throw unavailable()
  try {
    const document = await fetchDocument(context, settings, clientId, allowed)
    if (!document) {
      rememberNegative(context, clientId, 'invalid')
      return null
    }
    await remember(context, document)
    return toClient(document)
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'CLIENT_METADATA_UNAVAILABLE')
      rememberNegative(context, clientId, 'unavailable')
    throw error
  }
}
