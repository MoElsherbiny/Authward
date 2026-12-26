/**
 * Host settings shared by every component. `display: contents` keeps Angular's host element
 * out of the layout, so the markup inside lays out exactly like the React screens. It is set
 * through a style binding, which a strict Content Security Policy allows.
 */
export const CONTENTS: Readonly<Record<string, string>> = { '[style.display]': "'contents'" }
