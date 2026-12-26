import type { Logger } from '../logger/logger'

/** Builds `context.background`. Without `waitUntil` the work finishes before the response. */
export function createBackground(
  waitUntil: ((promise: Promise<unknown>) => void) | undefined,
  logger: Logger,
): (label: string, work: () => unknown) => Promise<void> {
  return async (label, work) => {
    const run = async (): Promise<void> => {
      try {
        await work()
      } catch (error) {
        logger.error(`The ${label} callback failed.`, { error: String(error) })
      }
    }
    if (waitUntil) waitUntil(run())
    else await run()
  }
}
