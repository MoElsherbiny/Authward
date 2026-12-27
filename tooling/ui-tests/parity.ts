import { afterEach, describe, expect, it } from 'vitest'
import { CASES, show } from './cases'
import type { FakeClient, Kit } from './kit'

const IDS = ['id', 'for', 'aria-labelledby', 'aria-describedby', 'aria-controls']

/** A copy of the element without comments. Frameworks need the ones in the page to update it. */
function withoutComments(element: Element): Element {
  const copy = element.cloneNode(true) as Element
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  while (walker.nextNode()) comments.push(walker.currentNode)
  for (const comment of comments) comment.parentNode?.removeChild(comment)
  return copy
}

/** The screen's markup with generated ids replaced, so two frameworks can be compared. */
export function shape(container: Element): string {
  const root = container.querySelector('.ag-root')
  if (!root) throw new Error('no root')
  const ids = new Map<string, string>()
  const name = (value: string): string =>
    value
      .split(' ')
      .map((id) => {
        if (!ids.has(id)) ids.set(id, `id${ids.size}`)
        return ids.get(id)
      })
      .join(' ')
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attr of IDS) {
      const value = element.getAttribute(attr)
      if (value) element.setAttribute(attr, name(value))
    }
    // Attribute order is not meaningful, so compare them sorted.
    const attrs = [...element.attributes].map((item) => [item.name, item.value] as const)
    for (const [key] of attrs) element.removeAttribute(key)
    for (const [key, value] of attrs.sort(([a], [b]) => a.localeCompare(b))) {
      element.setAttribute(key, value)
    }
  }
  return withoutComments(root).outerHTML
}

/** Holds a kit's markup to React's for every case, in English and Arabic. */
export function paritySuite<A extends FakeClient, B extends FakeClient>(
  kit: Kit<A>,
  react: Kit<B>,
  /** Evens out what a framework adds by itself, such as host elements. */
  tidy: (html: string) => string = (html) => html,
): void {
  afterEach(() => {
    document.body.replaceChildren()
  })
  describe('the same markup as React', () => {
    it.each(CASES.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
      for (const locale of ['en', 'ar']) {
        // Arrange
        const theirs = await show(react, item, { locale })
        const expected = shape(theirs.root)
        theirs.unmount()
        // Act
        const ours = await show(kit, item, { locale })
        const actual = tidy(shape(ours.root))
        ours.unmount()
        // Assert
        expect(actual).toBe(expected)
      }
    })
  })
}

/** Runs axe on every case, light and left to right, then dark and right to left. */
export function accessibilitySuite<C extends FakeClient>(
  kit: Kit<C>,
  violations: (container: HTMLElement) => Promise<readonly string[]>,
): void {
  afterEach(() => {
    document.body.replaceChildren()
  })
  describe('axe on the sign-in, request and prompt screens', () => {
    it.each(CASES.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
      for (const settings of [
        { locale: 'en', colorScheme: 'light' },
        { locale: 'ar', colorScheme: 'dark' },
      ]) {
        // Arrange
        const { root, unmount } = await show(kit, item, settings)
        // Act
        const found = await violations(root)
        unmount()
        // Assert
        expect(found).toEqual([])
      }
    })
  })
}
