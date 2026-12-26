import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** The looks every screen is shown in. */
export const MODES = ['light', 'dark', 'rtl']

const GROUPS = new Set(['Sign in', 'Account', 'Organizations'])
const ID = /^[a-z][a-z-]{0,40}$/
const UNSAFE = /<script|<iframe|<object|<embed|javascript:|\son[a-z]+=/i

function fail(message) {
  throw new Error(`Gallery: ${message}`)
}

/** Checks one manifest entry and returns only the fields the site uses. */
export function checkEntry(entry) {
  const { id, title, group, code } = entry ?? {}
  if (typeof id !== 'string' || !ID.test(id)) fail(`bad screen id ${JSON.stringify(id)}`)
  if (typeof title !== 'string' || title.length === 0 || title.length > 60)
    fail(`bad title for ${id}`)
  if (!GROUPS.has(group)) fail(`unknown group for ${id}`)
  if (typeof code !== 'string' || code.length === 0 || code.length > 400) fail(`bad code for ${id}`)
  return { id, title, group, code }
}

/** Checks one snapshot's markup. It is shown in a sandboxed frame, but must hold no script. */
export function checkMarkup(id, mode, html) {
  if (UNSAFE.test(html)) fail(`${id} (${mode}) holds script or an event handler`)
  if (!html.startsWith('<div class="ag-root"')) fail(`${id} (${mode}) is not a screen`)
  return html.trim()
}

/**
 * Reads the snapshots that `packages/react-ui/test/gallery.test.tsx` writes and returns
 * the gallery the site shows: the shared stylesheet and each screen in every mode.
 */
export async function buildGallery(dir, styles) {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  if (!Array.isArray(manifest) || manifest.length === 0) fail('the manifest is empty')
  const screens = []
  for (const raw of manifest) {
    const entry = checkEntry(raw)
    const html = {}
    for (const mode of MODES) {
      const text = await readFile(join(dir, `${entry.id}.${mode}.html`), 'utf8')
      html[mode] = checkMarkup(entry.id, mode, text)
    }
    screens.push({ ...entry, html })
  }
  return { styles: styles.trim(), screens }
}
