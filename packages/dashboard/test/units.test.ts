import { AuthwardError } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { resultURL } from '../src/actions'
import { ago, clip, count, formatDate, initials, toDate } from '../src/format'
import { html, SafeHtml } from '../src/html'
import { resolveDashboard } from '../src/options'
import { setup } from './fixtures'

describe('options', () => {
  it('fills in safe defaults', () => {
    // Arrange, Act
    const settings = resolveDashboard({})

    // Assert
    expect(settings).toEqual({
      basePath: '/auth-admin',
      title: undefined,
      stepUpWithin: 900,
      signInURL: '/',
      afterSignOutURL: '/',
      maxBodySize: 1_048_576,
    })
  })

  it.each([
    [{ basePath: 'admin' }, 'basePath'],
    [{ basePath: '/admin/' }, 'basePath'],
    [{ basePath: '/a//b' }, 'basePath'],
    [{ basePath: '/<x>' }, 'basePath'],
    [{ signInURL: 'https://evil.test' }, 'signInURL'],
    [{ signInURL: '//evil.test' }, 'signInURL'],
    [{ afterSignOutURL: '/\\evil.test' }, 'afterSignOutURL'],
    [{ stepUpWithin: 30 }, 'stepUpWithin'],
    [{ stepUpWithin: 7200 }, 'stepUpWithin'],
    [{ stepUpWithin: 90.5 }, 'stepUpWithin'],
    [{ maxBodySize: 0 }, 'maxBodySize'],
    [{ maxBodySize: -1 }, 'maxBodySize'],
    [{ maxBodySize: 1.5 }, 'maxBodySize'],
  ])('refuses %o', (options, name) => {
    // Act
    const make = () => setup(options)

    // Assert
    expect(make).toThrow(AuthwardError)
    expect(make).toThrow(`dashboard.${name}`)
  })
})

describe('html', () => {
  it('escapes every value unless it is already safe markup', () => {
    // Arrange
    const value = `<a href="x" onclick='y'>&\``

    // Act
    const out = html`<p>${value}${new SafeHtml('<b>ok</b>')}${null}${undefined}${false}${[1, html`<i>2</i>`]}</p>`

    // Assert
    expect(out.toString()).toBe(
      '<p>&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&#96;<b>ok</b>1<i>2</i></p>',
    )
  })
})

describe('format', () => {
  const now = new Date('2026-12-22T12:00:00Z')

  it('formats dates the same everywhere', () => {
    expect(formatDate('2026-12-22T04:30:59Z')).toBe('2026-12-22 04:30 UTC')
    expect(formatDate('garbage')).toBe('—')
    expect(formatDate(undefined)).toBe('—')
    expect(toDate(new Date('x'))).toBeNull()
    expect(toDate(0)?.getTime()).toBe(0)
  })

  it('says how long ago in rough words', () => {
    expect(ago(new Date(now.getTime() - 10_000), now)).toBe('just now')
    expect(ago(new Date(now.getTime() - 5 * 60_000), now)).toBe('5m ago')
    expect(ago(new Date(now.getTime() - 3 * 3_600_000), now)).toBe('3h ago')
    expect(ago(new Date(now.getTime() - 2 * 86_400_000), now)).toBe('2d ago')
    expect(ago(new Date(now.getTime() + 2 * 86_400_000), now)).toBe('in 2d')
    expect(ago(null, now)).toBe('—')
  })

  it('clips, counts and makes initials', () => {
    expect(clip('abcdef', 4)).toBe('abc…')
    expect(clip('', 4)).toBe('—')
    expect(clip(3)).toBe('—')
    expect(count(12480)).toBe('12,480')
    expect(count(1, 'user')).toBe('1 user')
    expect(count(2, 'user')).toBe('2 users')
    expect(initials('Ada King Lovelace')).toBe('AL')
    expect(initials('grace')).toBe('GR')
    expect(initials('   ')).toBe('?')
  })
})

describe('result addresses', () => {
  it('keeps only fixed codes in the redirect', () => {
    expect(resultURL({ location: '/a', done: 'banned' })).toBe('/a?done=banned')
    expect(resultURL({ location: '/a', error: 'CANNOT_ACT_ON_SELF' })).toBe(
      '/a?error=CANNOT_ACT_ON_SELF',
    )
    expect(resultURL({ location: '/a', error: '<script>' })).toBe('/a?error=FAILED')
    expect(resultURL({ location: '/a' })).toBe('/a')
  })
})
