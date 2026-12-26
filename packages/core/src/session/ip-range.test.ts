import { describe, expect, it } from 'vitest'
import { inRanges, isPrivateAddress, parseRange } from './ip-range'

describe('parseRange', () => {
  it.each([
    '',
    'localhost',
    '10.0.0.0/33',
    '10.0.0.0/8/8',
    '10.0.0.0/',
    '10.0.0.0/-1',
    '10.0.0.0/eight',
    '::1/129',
  ])('refuses %j', (text) => {
    // Act
    const range = parseRange(text)

    // Assert
    expect(range).toBeNull()
  })
})

describe('inRanges', () => {
  it.each([
    ['10.255.0.1', '10.0.0.0/8', true],
    ['11.0.0.1', '10.0.0.0/8', false],
    ['10.0.0.1', '10.0.0.1', true],
    ['10.0.0.2', '10.0.0.1', false],
    ['::ffff:10.0.0.1', '10.0.0.0/8', true],
    ['203.0.113.9', '0.0.0.0/0', true],
    ['2001:db8::1', '2001:db8::/32', true],
    ['2001:db9::1', '2001:db8::/32', false],
    ['1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7:8', true],
    ['fe80::1%eth0', 'fe80::/10', true],
    ['not an address', '0.0.0.0/0', false],
    ['not an address', '::/0', false],
  ])('says whether %s is inside %s', (address, text, expected) => {
    // Arrange
    const range = parseRange(text)
    if (!range) throw new Error('no range')

    // Act
    const inside = inRanges(address, [range])

    // Assert
    expect(inside).toBe(expected)
  })
})

describe('isPrivateAddress', () => {
  it('trusts only addresses on a private network', () => {
    // Arrange
    const addresses = ['127.0.0.1', '::1', 'fd00::1', '172.32.0.1', '8.8.8.8', 'unknown']

    // Act
    const results = addresses.map(isPrivateAddress)

    // Assert
    expect(results).toEqual([true, true, true, false, false, false])
  })
})
