import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutDatabase } from '../src'

const REASON = 'MySQL needs MYSQL_URL'
const messages: (string | undefined)[] = []

/** Registers the marker as a file does, with `REQUIRE_DATABASES` set or empty. */
function mark(required: string): void {
  vi.stubEnv('REQUIRE_DATABASES', required)
  withoutDatabase(REASON)
  vi.unstubAllEnvs()
}

describe('on a machine without the database', () => {
  mark('')

  it('leaves a skipped test that says what is missing', ({ task }) => {
    // Act
    const marker = task.suite?.tasks[0]

    // Assert
    expect(marker).toMatchObject({ name: REASON, mode: 'skip' })
  })
})

// The marker must fail here, so `fails` turns that into a pass.
describe('where REQUIRE_DATABASES is set', { fails: true }, () => {
  afterEach(({ task }) => {
    messages.push(task.result?.errors?.[0]?.message)
  })
  mark('1')
})

it('fails with the reason where REQUIRE_DATABASES is set', () => {
  // Assert
  expect(messages).toEqual([`REQUIRE_DATABASES is set, but ${REASON}.`])
})
