import { describe, expect, it } from 'vitest'
import * as all from './index'

const secrets = { clientId: 'my-id', clientSecret: 'my-secret' }

describe('social provider tenant and issuer hardening', () => {
  it('refuses non-HTTPS or credentialed GitLab issuer URLs', () => {
    // Act
    const gitHttp = () => all.gitlab({ ...secrets, issuer: 'http://git.example' })
    const gitCreds = () => all.gitlab({ ...secrets, issuer: 'https://user:pw@git.example' })

    // Assert
    expect(gitHttp).toThrow('gitlab.issuer')
    expect(gitCreds).toThrow('gitlab.issuer')
  })

  it('enforces MSA vs work tenant ids for Microsoft organizations and consumers', () => {
    // Arrange
    const msaTid = '9188040d-6c67-4c5b-b112-36a304b66dad'
    const orgTid = '11111111-2222-3333-4444-555555555555'
    const issuerOf = (tenantId: string) => {
      const { endpoints } = all.microsoft({ ...secrets, tenantId })
      if (typeof endpoints === 'function' || typeof endpoints.issuer !== 'function')
        throw new Error('expected issuer fn')
      return endpoints.issuer
    }
    const orgs = issuerOf('organizations')
    const consumers = issuerOf('consumers')

    // Act & Assert
    expect(orgs(`https://login.microsoftonline.com/${msaTid}/v2.0`, { tid: msaTid } as never)).toBe(
      false,
    )
    expect(orgs(`https://login.microsoftonline.com/${orgTid}/v2.0`, { tid: orgTid } as never)).toBe(
      true,
    )
    expect(
      consumers(`https://login.microsoftonline.com/${msaTid}/v2.0`, { tid: msaTid } as never),
    ).toBe(true)
    expect(
      consumers(`https://login.microsoftonline.com/${orgTid}/v2.0`, { tid: orgTid } as never),
    ).toBe(false)
  })
})
