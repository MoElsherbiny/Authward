import { describe, expect, it } from 'vitest'
import { FACEBOOK_VERSION_EXPIRES } from './facebook'

const MONTHS_LEFT = 6

describe('the default Graph API version', () => {
  it('has more than six months left; raise FACEBOOK_VERSION when this fails', () => {
    // Arrange
    const deadline = new Date()
    deadline.setUTCMonth(deadline.getUTCMonth() + MONTHS_LEFT)

    // Act
    const expires = new Date(`${FACEBOOK_VERSION_EXPIRES}T00:00:00Z`)

    // Assert
    expect(expires.getTime()).toBeGreaterThan(deadline.getTime())
  })
})
