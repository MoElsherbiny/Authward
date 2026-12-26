/** Stops resend buttons from hammering the server, and tells views how long to wait. */
export interface Cooldown {
  /** Starts the wait. Call it after a code or link was sent. */
  readonly start: () => void
  /** Whole seconds left, 0 when sending is allowed again. */
  readonly secondsLeft: () => number
}

/** Creates a {@link Cooldown} of `seconds`, using `now` as the clock. */
export function createCooldown(seconds: number, now: () => number = Date.now): Cooldown {
  let until = 0
  return {
    start() {
      until = now() + seconds * 1000
    },
    secondsLeft() {
      return Math.max(0, Math.ceil((until - now()) / 1000))
    },
  }
}

/** The error a flow returns when someone asks again too soon. */
export function coolingDown(secondsLeft: number): {
  readonly error: { readonly status: number; readonly code: string; readonly message: string }
  readonly retryAfter: number
} {
  return {
    error: { status: 429, code: 'TOO_MANY_REQUESTS', message: '' },
    retryAfter: secondsLeft,
  }
}

/** A running countdown. */
export interface Ticker {
  readonly stop: () => void
}

/** Calls `onTick` with the seconds left, now and then every second until it reaches 0. */
export function startTicker(secondsLeft: () => number, onTick: (left: number) => void): Ticker {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tick = (): void => {
    const left = secondsLeft()
    timer = left > 0 ? setTimeout(tick, 1000) : undefined
    onTick(left)
  }
  tick()
  return { stop: () => clearTimeout(timer) }
}
