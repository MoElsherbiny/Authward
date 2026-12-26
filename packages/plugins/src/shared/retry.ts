const WAITS = [50, 250]

/**
 * Tries work again after a short wait, up to three times in all. For writes an event listener
 * makes: nobody calls a listener again, so one brief database error would lose the record.
 */
export async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (const wait of WAITS) {
    try {
      return await work()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  return work()
}
