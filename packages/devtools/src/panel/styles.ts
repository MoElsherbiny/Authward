/** The panel's styles. They live in a shadow root, so they never touch your app. */
export const STYLES = `
:host { all: initial; }
* { box-sizing: border-box; }
.root {
  position: fixed; bottom: 16px; z-index: 2147483000;
  font: 13px/1.5 Cairo, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #ededed;
}
.root[data-side='right'] { right: 16px; }
.root[data-side='left'] { left: 16px; }
button {
  font: inherit; color: inherit; cursor: pointer; text-decoration: none;
  background: #111; border: 1px solid #333; border-radius: 8px; padding: 4px 12px;
  transition: background-color 120ms ease, border-color 120ms ease;
}
button:hover { background: #1a1a1a; border-color: #4d4d4d; }
button:focus-visible { outline: 2px solid #52a8ff; outline-offset: 2px; }
.toggle { border-radius: 999px; padding: 8px 16px; box-shadow: 0 8px 24px rgb(0 0 0 / 40%); }
.panel {
  width: min(400px, calc(100vw - 32px)); max-height: min(560px, calc(100vh - 96px));
  display: flex; flex-direction: column; margin-bottom: 8px;
  background: #0a0a0a; border: 1px solid #262626; border-radius: 12px;
  box-shadow: 0 16px 48px rgb(0 0 0 / 50%); overflow: hidden;
}
.panel[hidden] { display: none; }
header {
  display: flex; align-items: center; gap: 8px; padding: 12px 16px;
  border-bottom: 1px solid #262626;
}
h2 { flex: 1; margin: 0; font-size: 14px; font-weight: 600; }
.body { overflow: auto; padding: 8px 16px 16px; }
section { padding: 8px 0; border-bottom: 1px solid #1f1f1f; }
section:last-child { border-bottom: 0; }
h3 { margin: 0 0 4px; font-size: 12px; font-weight: 600; color: #a1a1a1; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; }
dt { color: #a1a1a1; }
dd { margin: 0; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.muted, .status { margin: 4px 0 0; color: #a1a1a1; }
.status[data-tone='error'] { color: #ff6166; }
@media (prefers-reduced-motion: reduce) { button { transition: none; } }
`
