import { it } from 'vitest'

const { process } = globalThis as { process?: { env: Record<string, string | undefined> } }

/**
 * Marks a suite that needs a database server which is not configured. It is skipped on your
 * machine, but fails where `REQUIRE_DATABASES` is set, so CI can't pass without testing.
 * @param reason such as `MySQL needs MYSQL_URL`
 */
export function withoutDatabase(reason: string): void {
  if (process?.env.REQUIRE_DATABASES)
    it(reason, () => {
      throw new Error(`REQUIRE_DATABASES is set, but ${reason}.`)
    })
  else it.skip(reason, () => {})
}
