import { post, type UiClient } from '../client'
import { describeDevice } from '../device'
import { baseOf, createEngine } from '../flow'
import type { FlowBase } from '../types'
import { type Rule, required } from '../validate'
import { canRetry } from './invitation'

/** `code`, then `review`, then `approved` or `denied`. `sign-in` when nobody is signed in. */
export type DeviceApprovalStep = 'code' | 'review' | 'approved' | 'denied' | 'sign-in'

/** What to show before the person decides. Anything the server doesn't know is `null`. */
export interface DeviceRequestData {
  /** The code as the server reads it, to compare with the one on the device. */
  readonly userCode: string
  readonly clientName: string
  readonly requestedAt: Date | null
  readonly ipAddress: string | null
  /** The program that asked, in its own words: show it as text and don't trust it. */
  readonly program: string | null
}

/** Approves a sign-in that was started on another device, such as a TV or a terminal. */
export interface DeviceApprovalFlow
  extends FlowBase<'userCode', DeviceApprovalStep, DeviceRequestData> {
  /** Looks up the typed code. */
  readonly submitCode: () => Promise<boolean>
  readonly approve: () => Promise<boolean>
  readonly deny: () => Promise<boolean>
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
const CONTROL = /[\u0000-\u001f\u007f]/g

const letters = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Writes a code the way devices show it, such as `WDJB-MJHT`. */
export function formatUserCode(value: string): string {
  const code = letters(value).slice(0, 32)
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

const userCodeRule: Rule = (value) =>
  required(value) ?? (/^[A-Z0-9]{4,32}$/.test(letters(value)) ? null : 'fields.invalidCode')

function programOf(agent: unknown): string | null {
  if (typeof agent !== 'string' || agent === '') return null
  const { browser, os } = describeDevice(agent)
  return browser && os ? `${browser}, ${os}` : agent.replace(CONTROL, '').slice(0, 80)
}

function requestData(answer: unknown, userCode: string): DeviceRequestData {
  const row = (answer ?? {}) as Readonly<Record<string, unknown>>
  const asked = new Date(String(row.requestedAt ?? ''))
  const name = row.clientName ?? row.clientId
  return {
    userCode: formatUserCode(userCode),
    clientName: typeof name === 'string' ? name.slice(0, 200) : '',
    requestedAt: Number.isNaN(asked.getTime()) ? null : asked,
    ipAddress: typeof row.ipAddress === 'string' ? row.ipAddress.slice(0, 64) : null,
    program: programOf(row.userAgent),
  }
}

/**
 * Creates the device approval flow. A code from the link only fills the field in: the person
 * still compares it with the one on their device. Needs the `deviceAuthorization` plugin.
 */
export function deviceApprovalFlow(
  client: UiClient,
  options: { readonly userCode?: string | null | undefined } = {},
): DeviceApprovalFlow {
  const engine = createEngine<'userCode', DeviceApprovalStep, DeviceRequestData>('code', {
    userCode: formatUserCode(options.userCode ?? ''),
  })
  const typed = (): string => letters(engine.get().values.userCode)
  const submitCode = (): Promise<boolean> =>
    engine.run({ rules: { userCode: [userCodeRule] } }, async () => {
      const query = { user_code: typed() }
      const result = await client.$fetch<unknown>({ path: '/device', method: 'GET', query })
      if (result.error?.status === 401) return { step: 'sign-in', status: 'idle' }
      if (result.error) return { error: codeError(result.error) }
      return { step: 'review', status: 'idle', data: requestData(result.data, typed()) }
    })
  const decide = (path: string, step: 'approved' | 'denied'): Promise<boolean> =>
    engine.run({}, async () => {
      if (engine.get().step !== 'review') return { status: 'idle' }
      const result = await post(client, path, { userCode: typed() })
      if (!result.error) return { step, data: null, clear: ['userCode'] }
      if (result.error.code === 'INVALID_TOKEN') engine.goTo('code', null)
      return { error: codeError(result.error) }
    })
  return {
    ...baseOf(engine),
    submitCode,
    approve: () => decide('/device/approve', 'approved'),
    deny: () => decide('/device/deny', 'denied'),
  }
}

/** A wrong code reads as a wrong code here, not as an expired link. */
function codeError<E extends { readonly code: string; readonly status: number }>(error: E): E {
  return error.code === 'INVALID_TOKEN' && !canRetry(error)
    ? { ...error, code: 'INVALID_USER_CODE' }
    : error
}
