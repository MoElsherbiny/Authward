/** One sign-in's wait for the browser to come back to the app. */
export interface PendingCallback {
  /** The link the browser returns to: a loopback URL or the app's deep link. */
  readonly callbackURL: string
  /** Resolves with the full link the browser came back on, or `null` on timeout or close. */
  wait(): Promise<string | null>
  /** Stops listening. Safe to call more than once. */
  close(): void
}

/** Starts listening for one sign-in's return, before the browser opens. */
export interface CallbackReceiver {
  start(): Promise<PendingCallback>
}

/** 16 random bytes as base64url: an unguessable path part for a loopback link. */
export function randomNonce(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** True when `returned` is `expected` itself, whatever query it carries. */
export function sameLink(returned: string, expected: string): boolean {
  try {
    const a = new URL(returned)
    const b = new URL(expected)
    return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname
  } catch {
    return false
  }
}

/** A promise that settles once, with a timer that settles it with `null`. */
export function onceWithTimeout(seconds: number): {
  promise: Promise<string | null>
  settle(value: string | null): void
} {
  let settle: (value: string | null) => void = () => {}
  const promise = new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), seconds * 1000)
    settle = (value) => {
      clearTimeout(timer)
      resolve(value)
    }
  })
  return { promise, settle: (value) => settle(value) }
}
