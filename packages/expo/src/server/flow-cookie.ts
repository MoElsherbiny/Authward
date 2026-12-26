import {
  type CookieContext,
  flowCookie,
  parseCookies,
  seal,
  serializeCookie,
  unseal,
} from '@authward/core'

const FLOW_PURPOSE = 'expo-flow'
const HELD_PURPOSE = 'expo-held-session'
/** How long the browser has to finish the provider's sign-in, in seconds. */
export const FLOW_TTL = 600
/** How long an emailed link's flow lasts, in seconds. The link itself may end sooner. */
export const LINK_FLOW_TTL = 3600

/** What a flow remembers between the app and `/expo/finish`. The app can't read or change it. */
export interface ExpoFlow {
  /** The app link the one-time code goes back to. */
  readonly callback: string
  /** The app's PKCE S256 challenge. Only the matching verifier can redeem the code. */
  readonly challenge: string
  readonly expiresAt: number
  /** The provider to link, and the app user who asked. */
  readonly link?: { readonly provider: string; readonly userId: string } | undefined
  /** The work email of an SSO sign-in. Sealed here so it stays out of the browser's history. */
  readonly ssoEmail?: string | undefined
  /** Name the challenge on the app link, for flows that finish after an app restart. */
  readonly named?: boolean | undefined
  /** The pending sign-in, as its cookie value, whose second step belongs to this flow. */
  readonly pending?: string | undefined
}

function readRaw(ctx: CookieContext, suffix: string): string | undefined {
  return parseCookies(ctx.headers.get('cookie')).get(flowCookie(ctx, suffix).name)
}

function write(ctx: CookieContext, suffix: string, value: string, maxAge: number): void {
  const { name, attributes } = flowCookie(ctx, suffix)
  ctx.setHeader('set-cookie', serializeCookie(name, value, { ...attributes, maxAge }))
}

/** The value of this browser's pending two-factor sign-in cookie. */
export const pendingSignIn = (ctx: CookieContext): string | undefined =>
  readRaw(ctx, 'sign_in_challenge')

/** Encrypts a flow, for a cookie or for the address the app opens. */
export function sealFlow(ctx: Pick<CookieContext, 'context'>, flow: ExpoFlow): Promise<string> {
  return seal(ctx.context, FLOW_PURPOSE, JSON.stringify(flow))
}

async function openJson<T>(ctx: CookieContext, purpose: string, sealed: string | undefined) {
  const json = sealed ? await unseal(ctx.context, purpose, sealed) : null
  return json ? (JSON.parse(json) as T) : null
}

/** Opens a sealed flow. Returns null when it is missing, changed or expired. */
export async function openFlow(
  ctx: CookieContext,
  sealed: string | undefined,
): Promise<ExpoFlow | null> {
  const flow = await openJson<ExpoFlow>(ctx, FLOW_PURPOSE, sealed)
  return flow && flow.expiresAt > ctx.context.now().getTime() ? flow : null
}

/** Saves the flow in an encrypted, HTTP-only cookie that lives as long as the flow. */
export async function saveFlow(ctx: CookieContext, flow: ExpoFlow): Promise<void> {
  write(ctx, 'expo_flow', await sealFlow(ctx, flow), FLOW_TTL)
}

/** Reads this browser's flow without clearing it. */
export function readFlow(ctx: CookieContext): Promise<ExpoFlow | null> {
  return openFlow(ctx, readRaw(ctx, 'expo_flow'))
}

interface Held {
  readonly token: string
  readonly challenge: string
}

/** Keeps the sign-in's session for `/expo/finish`, apart from the browser's own session. */
export async function holdSession(
  ctx: CookieContext,
  flow: ExpoFlow,
  token: string,
): Promise<void> {
  const held: Held = { token, challenge: flow.challenge }
  write(ctx, 'expo_session', await seal(ctx.context, HELD_PURPOSE, JSON.stringify(held)), FLOW_TTL)
}

/** The raw token of the session held for this flow, or null. */
export async function heldSession(ctx: CookieContext, flow: ExpoFlow): Promise<string | null> {
  const held = await openJson<Held>(ctx, HELD_PURPOSE, readRaw(ctx, 'expo_session'))
  return held?.challenge === flow.challenge ? held.token : null
}

/** Deletes the flow's cookies, so a flow is finished once. */
export function clearFlow(ctx: CookieContext): void {
  for (const suffix of ['expo_flow', 'expo_session'])
    if (readRaw(ctx, suffix) !== undefined) write(ctx, suffix, '', 0)
}
