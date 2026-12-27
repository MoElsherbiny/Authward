import { version } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider } from '../src'
import { galleryCases } from './gallery/cases'
import { fakeClient, flush, render } from './render'

const MODES = {
  light: { colorScheme: 'light', locale: 'en' },
  dark: { colorScheme: 'dark', locale: 'en' },
  rtl: { colorScheme: 'light', locale: 'ar' },
} as const

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'))
})

afterAll(() => {
  vi.useRealTimers()
})

afterEach(() => {
  document.body.innerHTML = ''
})

/**
 * The screen's markup without the shared stylesheet, which the gallery adds once. React's
 * generated ids are renumbered, so a snapshot doesn't change when other tests run first.
 */
function markup(container: HTMLElement): string {
  const ids = new Map<string, string>()
  const copy = container.cloneNode(true) as HTMLElement
  for (const style of copy.querySelectorAll('style')) style.remove()
  return copy.innerHTML.replace(/_r_[0-9a-z]+_/g, (id) => {
    if (!ids.has(id)) ids.set(id, `ag-${ids.size + 1}`)
    return ids.get(id) ?? id
  })
}

// React 18, which peer-floors.mjs tests, writes the same attributes in another order.
const test = it.skipIf(version.startsWith('18.'))

describe('gallery snapshots', () => {
  it('lists every screen once, with code to copy', async () => {
    // Arrange
    const ids = galleryCases.map((item) => item.id)
    const manifest = galleryCases.map(({ id, title, group, code }) => ({ id, title, group, code }))
    // Act
    const json = `${JSON.stringify(manifest, null, 2)}\n`
    // Assert
    expect(new Set(ids).size).toBe(ids.length)
    await expect(json).toMatchFileSnapshot('./__gallery__/manifest.json')
  })

  for (const item of galleryCases) {
    for (const [mode, settings] of Object.entries(MODES)) {
      test(`${item.id} looks the same in ${mode}`, async () => {
        // Arrange
        const client = fakeClient()
        item.seed?.(client)
        // Act
        const { container } = await render(
          <AuthUIProvider client={client} {...item.settings} {...settings}>
            {item.node}
          </AuthUIProvider>,
        )
        await flush()
        const html = markup(container)
        // Assert
        expect(html).toContain(`data-theme="${settings.colorScheme}"`)
        expect(html).toContain(mode === 'rtl' ? 'dir="rtl"' : 'dir="ltr"')
        expect(html).not.toMatch(/<script|javascript:|\son[a-z]+=/i)
        await expect(`${html}\n`).toMatchFileSnapshot(`./__gallery__/${item.id}.${mode}.html`)
      })
    }
  }
})
