/** Milliseconds of work between pauses. Short enough that other requests hardly notice. */
const SLICE = 8
/** Checks running at once. More would only take turns on the same thread. */
const MAX_RUNNING = 2

let running = 0

const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

/** Tells long work when to let other requests run. */
export function createPacer(): () => Promise<void> | undefined {
  let started = performance.now()
  return () => {
    if (performance.now() - started < SLICE) return undefined
    return pause(0).then(() => {
      started = performance.now()
    })
  }
}

/** Runs heavy work when few others are running, so many sign-ins at once can't pile up. */
export async function takeTurn<T>(work: () => Promise<T>): Promise<T> {
  // Asking again instead of being woken: on Workers one request can't wake another.
  while (running >= MAX_RUNNING) await pause(10)
  running += 1
  try {
    return await work()
  } finally {
    running -= 1
  }
}
