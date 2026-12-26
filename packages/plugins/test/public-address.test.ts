import { describe, expect, it } from 'vitest'
import { checkHost, dohAddresses, isPrivateAddress } from '../src/shared/public-address'

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::10.0.0.1',
    'not an address',
    '999.1.1.1',
  ])('refuses %s', (ip) => {
    // Arrange, Act, Assert
    expect(isPrivateAddress(ip)).toBe(true)
  })

  it.each(['93.184.215.14', '8.8.8.8', '172.32.0.1', '2606:4700::6810:84e5', '::ffff:8.8.8.8'])(
    'lets %s through',
    (ip) => {
      // Arrange, Act, Assert
      expect(isPrivateAddress(ip)).toBe(false)
    },
  )
})

describe('checkHost', () => {
  it('needs every address to be public, and tells a failed lookup apart', async () => {
    // Arrange
    const url = 'https://hooks.example.com/x'

    // Act
    const results = await Promise.all([
      checkHost(url, async () => ['93.184.215.14', '2606:4700::1']),
      checkHost(url, async () => ['93.184.215.14', '10.0.0.5']),
      checkHost(url, async () => []),
      checkHost(url, async () => {
        throw new Error('down')
      }),
      checkHost(url, null),
    ])

    // Assert
    expect(results).toEqual(['public', 'private', 'private', 'failed', 'public'])
  })

  it('reads A and AAAA records over DNS over HTTPS', async () => {
    // Arrange
    const asked: string[] = []
    const fetch = async (input: RequestInfo | URL) => {
      const url = String(input)
      asked.push(url)
      const v6 = url.endsWith('type=AAAA')
      const answer = v6
        ? [{ type: 28, data: '2606:4700::1' }]
        : [
            { type: 5, data: 'alias.example.' },
            { type: 1, data: '93.184.215.14' },
          ]
      return new Response(JSON.stringify({ Answer: answer }))
    }

    // Act
    const addresses = await dohAddresses(fetch)('hooks.example.com')

    // Assert
    expect(addresses).toEqual(['93.184.215.14', '2606:4700::1'])
    expect(asked).toEqual([
      'https://cloudflare-dns.com/dns-query?name=hooks.example.com&type=A',
      'https://cloudflare-dns.com/dns-query?name=hooks.example.com&type=AAAA',
    ])
  })
})
