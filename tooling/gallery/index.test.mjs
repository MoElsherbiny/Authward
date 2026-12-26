import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildGallery, checkEntry, checkMarkup, MODES } from './index.mjs'

const SCREEN = '<div class="ag-root" dir="ltr"><section class="ag-card"></section></div>'
const ENTRY = { id: 'sign-in', title: 'Sign in', group: 'Sign in', code: '<SignIn />' }
let dir

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
})

async function fixture(manifest, html = SCREEN) {
  dir = await mkdtemp(join(tmpdir(), 'gallery-'))
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  for (const mode of MODES) await writeFile(join(dir, `sign-in.${mode}.html`), `${html}\n`)
  return dir
}

describe('buildGallery', () => {
  it('bundles every screen in every mode with the stylesheet', async () => {
    // Arrange
    const folder = await fixture([ENTRY])
    // Act
    const gallery = await buildGallery(folder, ' .ag-root{} ')
    // Assert
    expect(gallery.styles).toBe('.ag-root{}')
    expect(gallery.screens).toEqual([
      { ...ENTRY, html: { light: SCREEN, dark: SCREEN, rtl: SCREEN } },
    ])
  })

  it('refuses markup with a script or an event handler', async () => {
    // Arrange
    const folder = await fixture([ENTRY], `${SCREEN}<img src=x onerror=alert(1)>`)
    // Act
    const result = buildGallery(folder, '')
    // Assert
    await expect(result).rejects.toThrow('holds script')
  })

  it('refuses an empty manifest', async () => {
    // Arrange
    const folder = await fixture([])
    // Act
    const result = buildGallery(folder, '')
    // Assert
    await expect(result).rejects.toThrow('empty')
  })
})

describe('checkEntry', () => {
  it('keeps only the fields the site uses', () => {
    // Act
    const entry = checkEntry({ ...ENTRY, extra: 'x' })
    // Assert
    expect(entry).toEqual(ENTRY)
  })

  it.each([
    [{ ...ENTRY, id: '../etc' }, 'bad screen id'],
    [{ ...ENTRY, group: 'Other' }, 'unknown group'],
    [{ ...ENTRY, code: '' }, 'bad code'],
    [{ ...ENTRY, title: 'x'.repeat(61) }, 'bad title'],
  ])('refuses %o', (entry, message) => {
    expect(() => checkEntry(entry)).toThrow(message)
  })
})

describe('checkMarkup', () => {
  it.each(['<script>x</script>', '<a href="javascript:x">', '<iframe src="x">'])(
    'refuses %s',
    (bad) => {
      expect(() => checkMarkup('a', 'light', `${SCREEN}${bad}`)).toThrow('holds script')
    },
  )

  it('refuses markup that is not a screen', () => {
    expect(() => checkMarkup('a', 'light', '<p>hi</p>')).toThrow('not a screen')
  })
})
