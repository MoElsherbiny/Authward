import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkHost,
  defaultResolveHost,
  dohAddresses,
  isPrivateAddress,
  type ResolveHost,
} from './public-address'

const URL_UNDER_TEST = 'https://hooks.example.com/x'
const noFetch = async (): Promise<Response> => {
  throw new Error('the network must not be used')
}

afterEach(() => vi.unstubAllGlobals())

describe('isPrivateAddress', () => {
  it.each([
    ['this network', '0.0.0.0'],
    ['a private 10/8 address', '10.1.2.3'],
    ['carrier-grade NAT, first', '100.64.0.1'],
    ['carrier-grade NAT, last', '100.127.255.255'],
    ['loopback', '127.0.0.1'],
    ['cloud metadata', '169.254.169.254'],
    ['the start of 172.16/12', '172.16.0.1'],
    ['the end of 172.16/12', '172.31.255.255'],
    ['the protocol block', '192.0.0.1'],
    ['a documentation address', '192.0.2.1'],
    ['the second documentation block', '198.51.100.1'],
    ['the third documentation block', '203.0.113.1'],
    ['a home network', '192.168.1.1'],
    ['a benchmark network', '198.18.0.1'],
    ['multicast', '224.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['an octet over 255', '999.1.1.1'],
    ['a host name', 'localhost'],
    ['nothing', ''],
  ])('refuses %s', (_label, ip) => {
    // Act
    const refused = isPrivateAddress(ip)

    // Assert
    expect(refused).toBe(true)
  })

  it.each([
    ['the unspecified address', '::'],
    ['loopback', '::1'],
    ['mapped loopback', '::ffff:127.0.0.1'],
    ['mapped cloud metadata in hex', '::ffff:a9fe:a9fe'],
    ['an IPv4-compatible private address', '::10.0.0.1'],
    ['an IPv4-translated address', '::ffff:0:8.8.8.8'],
    ['NAT64 to a private address', '64:ff9b::10.0.0.1'],
    ['RFC 8215 local-use NAT64 even with public low bits', '64:ff9b:1::8.8.8.8'],
    ['Teredo tunneling 2001::/32', '2001:0:4136:e378:8000:63bf:3fff:fdd2'],
    ['IETF protocol / benchmarking 2001:2::/48', '2001:2::1'],
    ['discard-only', '100::1'],
    ['documentation', '2001:db8::1'],
    ['6to4', '2002:7f00:1::'],
    ['unique local', 'fd00::1'],
    ['link-local', 'fe80::1'],
    ['site-local', 'fec0::1'],
    ['multicast', 'ff02::1'],
    ['two gaps', '1::2::3'],
    ['too few groups', '1:2:3'],
    ['too many groups', '1:2:3:4:5:6:7:8:9'],
    ['a group that is not hex', '2606:4700::zzzz'],
    ['a mapped octet over 255', '::ffff:999.1.1.1'],
  ])('refuses IPv6 %s', (_label, ip) => {
    // Act
    const refused = isPrivateAddress(ip)

    // Assert
    expect(refused).toBe(true)
  })

  it.each([
    '8.8.8.8',
    '100.63.255.255',
    '100.128.0.1',
    '169.253.1.1',
    '172.15.0.1',
    '172.32.0.1',
    '192.0.1.1',
    '192.169.0.1',
    '198.20.0.1',
    '223.255.255.255',
    '2606:4700::6810:84e5',
    '2606:4700:0:0:0:0:6810:84E5',
    '2001:4860:4860::8888',
    '::ffff:8.8.8.8',
    '64:ff9b::8.8.8.8',
  ])('lets the public address %s through', (ip) => {
    // Act
    const refused = isPrivateAddress(ip)

    // Assert
    expect(refused).toBe(false)
  })
})

describe('checkHost', () => {
  const answers = (...ips: string[]): ResolveHost => vi.fn(async () => ips)

  it.each([
    ['only public addresses', ['93.184.215.14', '2606:4700::1'], 'public'],
    ['one private address among public ones', ['93.184.215.14', '10.0.0.5'], 'private'],
    ['no address', [], 'private'],
  ])('judges a name with %s', async (_label, ips, expected) => {
    // Arrange
    const resolve = answers(...ips)

    // Act
    const result = await checkHost(URL_UNDER_TEST, resolve)

    // Assert
    expect(result).toBe(expected)
    expect(resolve).toHaveBeenCalledWith('hooks.example.com')
  })

  it('never calls a failed lookup or a broken URL public', async () => {
    // Arrange
    const down: ResolveHost = async () => {
      throw new Error('down')
    }

    // Act
    const failed = await checkHost(URL_UNDER_TEST, down)
    const broken = await checkHost('not a url', answers('8.8.8.8'))

    // Assert
    expect([failed, broken]).toEqual(['failed', 'failed'])
  })

  it('skips the lookup only when it is turned off', async () => {
    // Act
    const result = await checkHost(URL_UNDER_TEST, null)

    // Assert
    expect(result).toBe('public')
  })
})

describe('dohAddresses', () => {
  it('keeps A and AAAA records, and drops aliases and malformed answers', async () => {
    // Arrange
    const asked: string[] = []
    const fetch = async (input: string | URL | Request): Promise<Response> => {
      const url = new URL(String(input))
      asked.push(`${url.searchParams.get('name')} ${url.searchParams.get('type')}`)
      if (url.searchParams.get('type') === 'AAAA')
        return Response.json({ Answer: [{ type: 28, data: '2606:4700::1' }] })
      return Response.json({
        Answer: [
          { type: 5, data: 'alias.example.' },
          { type: 1, data: 42 },
          { type: 1, data: '93.184.215.14' },
        ],
      })
    }

    // Act
    const addresses = await dohAddresses(fetch)('a&b.example')

    // Assert
    expect(addresses).toEqual(['93.184.215.14', '2606:4700::1'])
    expect(asked).toEqual(['a&b.example A', 'a&b.example AAAA'])
  })

  it('finds nothing for an unknown name, so the host is refused', async () => {
    // Arrange
    const resolve = dohAddresses(async () => Response.json({ Status: 3 }))

    // Act
    const result = await checkHost(URL_UNDER_TEST, resolve)

    // Assert
    expect(result).toBe('private')
  })

  it('throws when the DNS service answers with an error', async () => {
    // Arrange
    const resolve = dohAddresses(async () => new Response('', { status: 503 }))

    // Act
    const result = resolve('hooks.example.com')

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('sets redirect: error and a timeout signal on DoH requests', async () => {
    // Arrange
    const inits: RequestInit[] = []
    const fetch = async (_input: string | URL | Request, init: RequestInit = {}) => {
      inits.push(init)
      return Response.json({ Answer: [{ type: 1, data: '93.184.215.14' }] })
    }

    // Act
    await dohAddresses(fetch)('hooks.example.com')

    // Assert
    expect(inits).toHaveLength(2)
    for (const init of inits) {
      expect(init.redirect).toBe('error')
      expect(init.signal).toBeInstanceOf(AbortSignal)
    }
  })
})

describe('defaultResolveHost', () => {
  it("asks the operating system through Node's own lookup", async () => {
    // Arrange
    const lookup = vi.fn(async () => [{ address: '10.0.0.5' }, { address: '8.8.8.8' }])
    vi.stubGlobal('process', { getBuiltinModule: () => ({ lookup }) })

    // Act
    const addresses = await defaultResolveHost(noFetch)('intranet.example')

    // Assert
    expect(addresses).toEqual(['10.0.0.5', '8.8.8.8'])
    expect(lookup).toHaveBeenCalledWith('intranet.example', { all: true })
  })

  it.each([
    ['there is no process', undefined],
    ['the module has no lookup', { getBuiltinModule: () => ({}) }],
    [
      'loading the module throws',
      {
        getBuiltinModule: () => {
          throw new Error('blocked')
        },
      },
    ],
  ])('falls back to DNS over HTTPS when %s', async (_label, process) => {
    // Arrange
    vi.stubGlobal('process', process)
    const fetch = vi.fn(async () => Response.json({ Answer: [{ type: 1, data: '8.8.8.8' }] }))

    // Act
    const addresses = await defaultResolveHost(fetch)('hooks.example.com')

    // Assert
    expect(addresses).toEqual(['8.8.8.8'])
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
