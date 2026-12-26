import type { ClientResult } from '@authward/client'
import { baseOf, createEngine, type Engine } from '../flow'
import type { FlowBase } from '../types'
import { canRetry } from './invitation'

/**
 * `loading`, then `ready`. `sign-in` when nobody is signed in, `invalid` when the request is
 * unknown, used or over, and `error` when the server couldn't be asked.
 */
export type RequestStep = 'loading' | 'sign-in' | 'ready' | 'invalid' | 'error' | 'done'

/** What pages that answer a request from another program share: consent and sign-out. */
export interface RequestFlow<D> extends FlowBase<never, RequestStep, D> {
  /** Reads the request. Runs once when a view mounts, and again to retry. */
  readonly load: () => Promise<boolean>
}

/** The answer a request page sends the browser on with. */
export interface RedirectAnswer {
  readonly redirectTo?: unknown
}

const ID = /^[\w.~-]{1,256}$/
const UNSAFE = /^(javascript|data|vbscript|blob|file|about|filesystem):/i
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
const CONTROL = /[\u0000-\u001f\u007f]/

/**
 * The address to go to after an answer: a site, or an app's own link such as
 * `com.example.app:/callback`. Addresses that run code in this page give `null`.
 */
export function handOffURL(value: unknown): string | null {
  if (typeof value !== 'string' || CONTROL.test(value) || UNSAFE.test(value.trim())) return null
  try {
    return new URL(value).href
  } catch {
    return null
  }
}

/** The engine behind the request pages. */
export function requestFlow<D>(
  id: string | null | undefined,
  read: () => Promise<ClientResult<unknown>>,
  parse: (data: unknown) => D | null,
): { readonly base: RequestFlow<D>; readonly answer: (send: Send) => Promise<string | null> } {
  const valid = ID.test(id ?? '')
  const engine: Engine<never, RequestStep, D> = createEngine<never, RequestStep, D>(
    valid ? 'loading' : 'invalid',
    {},
  )
  const load = (): Promise<boolean> => {
    if (!valid) return Promise.resolve(false)
    return engine.run({}, async () => {
      const result = await read()
      if (result.error?.status === 401) return { step: 'sign-in', status: 'idle' }
      if (result.error && canRetry(result.error)) {
        engine.goTo('error')
        return { error: result.error }
      }
      const data = result.error ? null : parse(result.data)
      return data ? { step: 'ready', status: 'idle', data } : { step: 'invalid', status: 'idle' }
    })
  }
  const answer = async (send: Send): Promise<string | null> => {
    if (engine.get().step !== 'ready') return null
    let url: string | null = null
    await engine.run({}, async () => {
      const result = await send()
      if (result.error?.code === 'INVALID_TOKEN') return { step: 'invalid', status: 'idle' }
      if (result.error) return { error: result.error }
      url = handOffURL(result.data?.redirectTo)
      return { step: 'done' }
    })
    return url
  }
  return { base: { ...baseOf(engine), load }, answer }
}

type Send = () => Promise<ClientResult<RedirectAnswer>>
