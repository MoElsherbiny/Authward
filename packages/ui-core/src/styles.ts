/**
 * The palettes. The dark one is written once and used twice, for `data-theme="dark"` and
 * for `data-theme="system"` when the device is in dark mode, so the two can never drift.
 */
const FONT =
  'Cairo,"Cairo Variable",system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Arabic",sans-serif'
const SHARED = { radius: '6px', font: FONT }
const LIGHT_COLORS = {
  bg: '#fff',
  fg: '#171717',
  muted: '#666',
  border: '#e6e6e6',
  'input-bg': '#fff',
  accent: '#171717',
  'accent-fg': '#fff',
  danger: '#c62828',
  'danger-fg': '#fff',
  success: '#1b7f3b',
  ring: '#2563eb',
  'input-border': '#8f8f8f',
}
const DARK_COLORS = {
  bg: '#0a0a0a',
  fg: '#ededed',
  muted: '#a1a1a1',
  border: '#2e2e2e',
  'input-bg': '#111',
  accent: '#ededed',
  'accent-fg': '#0a0a0a',
  danger: '#ff6b6b',
  'danger-fg': '#0a0a0a',
  success: '#4ade80',
  ring: '#60a5fa',
  'input-border': '#6b6b6b',
}

/** Each color falls back to the built-in one, so a theme can set `--ag-dark-accent` alone. */
const palette = (scheme: 'light' | 'dark', colors: Readonly<Record<string, string>>): string =>
  Object.entries({ ...colors, ...SHARED })
    .map(([name, value]) => `--ag-${name}:var(--ag-${scheme}-${name},${value})`)
    .join(';')

const LIGHT = `${palette('light', LIGHT_COLORS)};
--ag-page:color-mix(in srgb,var(--ag-bg) 97%,var(--ag-fg));
--ag-hover:color-mix(in srgb,var(--ag-fg) 5%,transparent);
--ag-shadow:0 1px 2px rgb(0 0 0/.04),0 12px 32px -12px rgb(0 0 0/.12);
--ag-field-shadow:0 1px 2px rgb(0 0 0/.05)`

const DARK = `${palette('dark', DARK_COLORS)};
--ag-page:color-mix(in srgb,var(--ag-bg) 60%,#000);
--ag-hover:color-mix(in srgb,var(--ag-fg) 8%,transparent);
--ag-shadow:0 0 0 1px rgb(255 255 255/.02),0 16px 40px -16px rgb(0 0 0/.7);
--ag-field-shadow:none`

/** Base: the card, the page, type and layout. */
const BASE = `
.ag-root{${LIGHT};
color:var(--ag-fg);font-family:var(--ag-font);font-size:14px;line-height:1.5;
-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
.ag-root[data-theme="dark"]{${DARK};color-scheme:dark}
@media (prefers-color-scheme:dark){.ag-root[data-theme="system"]{${DARK};color-scheme:dark}}
.ag-root *,.ag-root *::before,.ag-root *::after{box-sizing:border-box}
.ag-card{inline-size:100%;max-inline-size:400px;margin-inline:auto;padding:32px;color:var(--ag-fg);
background:var(--ag-bg);border:1px solid var(--ag-border);border-radius:calc(var(--ag-radius) * 2);
box-shadow:var(--ag-shadow)}
.ag-page{display:grid;justify-items:center;align-content:start;min-block-size:100dvh;
padding:clamp(24px,10vh,112px) 16px 48px;background:var(--ag-page)}
.ag-page-stack{display:grid;gap:24px;inline-size:min(100%,40rem)}
.ag-page-stack>.ag-card{max-inline-size:none}
.ag-page:not([data-page="account"],[data-page="organization"]) .ag-page-stack{inline-size:min(100%,400px)}
.ag-title{margin:0 0 24px;font-size:22px;font-weight:600;line-height:1.25;letter-spacing:-0.02em}
.ag-title:has(+.ag-subtitle){margin-block-end:6px}
.ag-title:focus{outline:none}
.ag-subtitle{margin:0 0 24px;color:var(--ag-muted);font-size:14px}
.ag-form{display:flex;flex-direction:column;gap:16px}
.ag-form>[role="alert"]:empty,.ag-form>[role="status"]:empty{margin-block-end:-16px}
.ag-field{display:flex;flex-direction:column;gap:6px;min-inline-size:0}
.ag-label{font-size:13px;font-weight:500;line-height:1.4;color:var(--ag-fg)}
.ag-hint{margin:0;color:var(--ag-muted);font-size:13px;line-height:1.45}
.ag-error{margin:0;color:var(--ag-danger);font-size:13px;line-height:1.45;animation:ag-in .15s ease-out}
.ag-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px}
.ag-row:empty{display:none}
.ag-label>.ag-row{justify-content:flex-start;gap:12px}
.ag-row:has(>.ag-link:only-child){justify-content:flex-end;margin-block-start:-8px}
.ag-sr-only{position:absolute;inline-size:1px;block-size:1px;padding:0;margin:-1px;overflow:hidden;
clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:480px){.ag-card{padding:24px 20px}.ag-page{padding-block-start:24px}
.ag-title{font-size:20px}}
`

/** Inputs, selects, checkboxes and the button inside a field. */
const FIELDS = `
.ag-input{display:block;inline-size:100%;min-block-size:40px;margin:0;padding:8px 12px;font:inherit;
font-size:14px;line-height:1.4;color:var(--ag-fg);background:var(--ag-input-bg);
border:1px solid var(--ag-input-border);border-radius:var(--ag-radius);box-shadow:var(--ag-field-shadow);
outline:2px solid transparent;outline-offset:2px;caret-color:var(--ag-fg);appearance:none;
transition:border-color .15s ease,box-shadow .15s ease,background-color .15s ease}
.ag-input::placeholder{color:var(--ag-muted);opacity:1}
.ag-input:hover:not(:disabled,:focus){border-color:color-mix(in srgb,var(--ag-input-border) 55%,var(--ag-fg))}
.ag-input:focus{border-color:var(--ag-ring);
box-shadow:var(--ag-field-shadow),0 0 0 3px color-mix(in srgb,var(--ag-ring) 25%,transparent)}
.ag-input[aria-invalid="true"]{border-color:var(--ag-danger)}
.ag-input[aria-invalid="true"]:focus{border-color:var(--ag-danger);
box-shadow:0 0 0 3px color-mix(in srgb,var(--ag-danger) 22%,transparent)}
.ag-input:disabled{color:var(--ag-muted);background:var(--ag-page);border-color:var(--ag-border);
box-shadow:none;cursor:not-allowed}
.ag-input:-webkit-autofill{-webkit-text-fill-color:var(--ag-fg);
box-shadow:0 0 0 1000px var(--ag-input-bg) inset;transition:background-color 9999s}
.ag-input:-webkit-autofill:focus{box-shadow:0 0 0 1000px var(--ag-input-bg) inset,
0 0 0 3px color-mix(in srgb,var(--ag-ring) 25%,transparent)}
select.ag-input{padding-inline-end:36px;cursor:pointer;
background-image:linear-gradient(45deg,transparent 50%,var(--ag-muted) 50%),
linear-gradient(135deg,var(--ag-muted) 50%,transparent 50%);
background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;background-size:5px 5px;
background-repeat:no-repeat}
[dir="rtl"] select.ag-input{background-position:13px 50%,18px 50%}
.ag-code{min-block-size:48px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:20px;
letter-spacing:0.4em;text-indent:0.4em;font-variant-numeric:tabular-nums;text-align:center;direction:ltr}
.ag-input-row{position:relative;display:flex;align-items:center;gap:8px}
.ag-input-row:has(>.ag-input-action) .ag-input{padding-inline-end:44px}
.ag-input-action{position:absolute;inset-block:4px;inset-inline-end:4px;display:inline-grid;place-items:center;
inline-size:32px;padding:0;color:var(--ag-muted);background:transparent;border:0;
border-radius:calc(var(--ag-radius) - 2px);outline:2px solid transparent;cursor:pointer;
transition:color .15s ease,background-color .15s ease}
.ag-input-action:hover{color:var(--ag-fg);background:var(--ag-hover)}
.ag-input-action:focus-visible{color:var(--ag-fg);outline:2px solid var(--ag-ring);outline-offset:0}
.ag-input-action svg{inline-size:16px;block-size:16px}
.ag-check{display:flex;align-items:center;gap:8px;inline-size:fit-content;font-size:14px;cursor:pointer}
.ag-check input{inline-size:16px;block-size:16px;flex:none;margin:0;accent-color:var(--ag-accent);cursor:pointer}
.ag-check input:focus-visible{outline:2px solid var(--ag-ring);outline-offset:2px}
@media (max-width:480px){.ag-input{font-size:16px}.ag-code{font-size:20px}}
`

/** Buttons and links, with hover, press, focus, busy and disabled looks. */
const ACTIONS = `
.ag-button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;
min-block-size:40px;margin:0;padding:8px 16px;font:inherit;font-size:14px;font-weight:500;line-height:1.25;
text-align:center;text-decoration:none;color:var(--ag-accent-fg);background:var(--ag-accent);
border:1px solid var(--ag-accent);border-radius:var(--ag-radius);outline:2px solid transparent;
outline-offset:2px;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;
transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,
transform .1s ease,opacity .15s ease}
.ag-button:hover:not(:disabled){background:color-mix(in srgb,var(--ag-accent) 85%,var(--ag-bg));
border-color:color-mix(in srgb,var(--ag-accent) 85%,var(--ag-bg))}
.ag-button:active:not(:disabled){transform:scale(0.985)}
.ag-button:focus-visible{box-shadow:0 0 0 2px var(--ag-bg),0 0 0 4px var(--ag-ring)}
.ag-button:disabled{opacity:0.5;cursor:not-allowed}
.ag-button[aria-busy="true"]{opacity:0.8;cursor:progress}
.ag-button[data-variant="secondary"]{color:var(--ag-fg);background:var(--ag-input-bg);
border-color:var(--ag-border);box-shadow:var(--ag-field-shadow)}
.ag-button[data-variant="secondary"]:hover:not(:disabled){background:color-mix(in srgb,var(--ag-fg) 5%,var(--ag-input-bg));
border-color:color-mix(in srgb,var(--ag-border) 70%,var(--ag-fg))}
.ag-button[data-variant="secondary"]:focus-visible{box-shadow:0 0 0 2px var(--ag-bg),0 0 0 4px var(--ag-ring)}
.ag-button[data-variant="danger"]{color:var(--ag-danger-fg);background:var(--ag-danger);border-color:var(--ag-danger)}
.ag-button[data-variant="danger"]:hover:not(:disabled){background:color-mix(in srgb,var(--ag-danger) 88%,var(--ag-fg));
border-color:color-mix(in srgb,var(--ag-danger) 88%,var(--ag-fg))}
.ag-link{padding:0;font:inherit;color:var(--ag-fg);background:none;border:0;border-radius:4px;
text-decoration:underline;text-decoration-color:transparent;text-decoration-thickness:1px;
text-underline-offset:4px;outline:2px solid transparent;outline-offset:2px;cursor:pointer;
transition:color .15s ease,text-decoration-color .15s ease}
.ag-link:hover{text-decoration-color:currentColor}
.ag-link:focus-visible{outline:2px solid var(--ag-ring)}
.ag-row>.ag-link,.ag-form>.ag-link{font-size:13px;color:var(--ag-muted)}
.ag-row>.ag-link:hover,.ag-form>.ag-link:hover{color:var(--ag-fg)}
.ag-form>.ag-link{align-self:center}
.ag-form>.ag-button+.ag-link{margin-block-start:4px}
.ag-spinner{inline-size:14px;block-size:14px;flex:none;border:2px solid currentColor;
border-inline-end-color:transparent;border-radius:50%;animation:ag-spin .7s linear infinite}
`

/** Alerts, lists, badges, codes, the avatar menu and the strength meter. */
const PARTS = `
.ag-alert{margin:0;padding:10px 12px;font-size:13px;line-height:1.45;border:1px solid;
border-radius:var(--ag-radius);animation:ag-in .15s ease-out}
.ag-alert[data-tone="error"]{color:var(--ag-danger);background:color-mix(in srgb,var(--ag-danger) 6%,var(--ag-bg));
border-color:color-mix(in srgb,var(--ag-danger) 30%,var(--ag-bg))}
.ag-alert[data-tone="success"]{color:var(--ag-success);background:color-mix(in srgb,var(--ag-success) 6%,var(--ag-bg));
border-color:color-mix(in srgb,var(--ag-success) 30%,var(--ag-bg))}
.ag-meter{block-size:4px;background:var(--ag-border);border-radius:999px;overflow:hidden}
.ag-meter span{display:block;block-size:100%;background:var(--ag-fg);border-radius:inherit;
transition:inline-size .25s ease}
.ag-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none;background:var(--ag-bg);
border:1px solid var(--ag-border);border-radius:calc(var(--ag-radius) + 2px);overflow:hidden}
.ag-list:empty{display:none}
.ag-item{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px}
.ag-item+.ag-item{border-block-start:1px solid var(--ag-border)}
.ag-item-text{display:flex;flex-direction:column;gap:2px;min-inline-size:0}
.ag-item-text>.ag-label{font-size:14px;overflow-wrap:anywhere}
.ag-item .ag-button{min-block-size:32px;padding:4px 12px;font-size:13px}
.ag-item .ag-input{min-block-size:32px;padding-block:4px}
.ag-badge{display:inline-flex;align-items:center;padding:1px 8px;font-size:12px;font-weight:500;
color:var(--ag-muted);background:var(--ag-hover);border:1px solid var(--ag-border);border-radius:999px}
.ag-codes{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 16px;margin:0;padding:16px;list-style:none;
font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;direction:ltr;
background:var(--ag-page);border:1px solid var(--ag-border);border-radius:var(--ag-radius)}
.ag-secret{padding:8px 12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;
word-break:break-all;direction:ltr;background:var(--ag-page);border:1px solid var(--ag-border);
border-radius:var(--ag-radius)}
.ag-danger{border-color:color-mix(in srgb,var(--ag-danger) 45%,var(--ag-border))}
.ag-avatar{display:inline-grid;place-items:center;inline-size:32px;block-size:32px;flex:none;border-radius:50%;
font-size:12px;font-weight:600;object-fit:cover;color:var(--ag-fg);background:var(--ag-hover);
box-shadow:inset 0 0 0 1px var(--ag-border)}
.ag-user{position:relative;display:inline-block}
.ag-user-trigger{display:inline-grid;padding:0;background:none;border:0;border-radius:50%;cursor:pointer;
outline:2px solid transparent;transition:box-shadow .15s ease}
.ag-user-trigger:hover{box-shadow:0 0 0 3px var(--ag-hover)}
.ag-user-trigger:focus-visible{box-shadow:0 0 0 2px var(--ag-bg),0 0 0 4px var(--ag-ring)}
.ag-user-menu{position:absolute;inset-inline-end:0;inset-block-start:calc(100% + 8px);z-index:10;
min-inline-size:260px;display:flex;flex-direction:column;gap:8px;animation:ag-in .12s ease-out}
.ag-user-menu>.ag-card{padding:16px;box-shadow:0 16px 48px -12px rgb(0 0 0/.25)}
`

/** Sign-in options, the prompt to confirm it's you, and what a request page lists. */
const REQUESTS = `
.ag-logo{display:block;max-inline-size:160px;max-block-size:48px;margin:0 0 20px}
.ag-providers{display:flex;flex-direction:column;gap:8px}
.ag-icon{inline-size:18px;block-size:18px;flex:none}
.ag-divider{display:flex;align-items:center;gap:12px;margin:0;color:var(--ag-muted);font-size:13px}
.ag-divider::before,.ag-divider::after{content:"";flex:1;block-size:1px;background:var(--ag-border)}
.ag-dialog{inline-size:min(100% - 32px,400px);margin:auto;padding:0;color:inherit;background:none;border:0;
overflow:visible}
.ag-dialog::backdrop{background:rgb(0 0 0/.5)}
.ag-details{display:grid;gap:12px;margin:0;padding:16px;background:var(--ag-page);
border:1px solid var(--ag-border);border-radius:var(--ag-radius);font-size:13px}
.ag-details dt{color:var(--ag-muted)}
.ag-details dd{margin:2px 0 0;overflow-wrap:anywhere}
.ag-scopes{margin:0;padding-inline-start:20px;font-size:14px}
.ag-scopes li+li{margin-block-start:4px}
`

/** Motion, and the fallbacks for people who ask for less motion or high contrast. */
const MOTION = `
@keyframes ag-spin{to{transform:rotate(360deg)}}
@keyframes ag-in{from{opacity:0;transform:translateY(-2px)}}
@media (prefers-reduced-motion:reduce){.ag-root *,.ag-root *::before,.ag-root *::after{
animation:none !important;transition:none !important}.ag-button:active:not(:disabled){transform:none}}
@media (forced-colors:active){.ag-input,.ag-button,.ag-card,.ag-list{border:1px solid CanvasText}
.ag-input:focus,.ag-button:focus-visible,.ag-link:focus-visible,.ag-input-action:focus-visible,
.ag-user-trigger:focus-visible,.ag-check input:focus-visible{outline:2px solid Highlight;outline-offset:2px}}
`

/**
 * The stylesheet for every screen: light and dark themes, logical properties for
 * right-to-left, visible focus rings, 40px targets (16px text on phones so iOS doesn't
 * zoom), and no motion when people ask for less.
 */
export const authwardStyles: string = BASE + FIELDS + ACTIONS + PARTS + REQUESTS + MOTION
