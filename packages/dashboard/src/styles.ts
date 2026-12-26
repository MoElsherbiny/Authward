/**
 * The dashboard's styles: one sheet, no web fonts and no images, so the page needs
 * nothing from outside the server. Light and dark follow the visitor's system setting.
 * Spacing sits on a 4 and 8 pixel grid.
 */
export const STYLES: string = `
:root{color-scheme:light dark;--bg:#fafafa;--surface:#fff;--fg:#111;--muted:#666;--subtle:#8f8f8f;
--border:#eaeaea;--hover:#f5f5f5;--accent:#0a7cff;--ok:#0a753d;--ok-bg:#e8f7ee;--warn:#a35200;
--warn-bg:#fff4e0;--bad:#d1242f;--bad-fg:#fff;--bad-bg:#fdecec;--focus:#0a7cff66;
--font:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#000;--surface:#0a0a0a;--fg:#ededed;--muted:#a1a1a1;
--subtle:#7a7a7a;--border:#262626;--hover:#141414;--accent:#3291ff;--ok:#3fcf8e;--ok-bg:#0d2a1b;
--warn:#f5a623;--warn-bg:#2b1d05;--bad:#ff6166;--bad-fg:#0a0a0a;--bad-bg:#2c0b0e;--focus:#3291ff80}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 var(--font)}
a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.top{background:var(--surface);border-bottom:1px solid var(--border)}
.bar{display:flex;align-items:center;gap:12px;height:64px;max-width:1248px;margin:0 auto;padding:0 24px}
.crumbs{display:flex;align-items:center;gap:8px;min-width:0;font-weight:500}
.crumbs .sep{color:var(--border);font-size:20px;font-weight:300}
.crumbs .here{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.logo{display:inline-flex;width:24px;height:24px}.grow{flex:1}
.who{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:13px}
.avatar{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:50%;
background:linear-gradient(135deg,#7928ca,#0a7cff);color:#fff;font-size:12px;font-weight:600}
.tabs{display:flex;gap:4px;max-width:1248px;margin:0 auto;padding:0 16px;overflow-x:auto;scrollbar-width:thin}
.tab{display:block;padding:12px 8px;margin:0 4px;color:var(--muted);border-bottom:2px solid transparent;
white-space:nowrap;font-size:14px}.tab:hover{color:var(--fg);text-decoration:none}
.tab[aria-current=page]{color:var(--fg);border-bottom-color:var(--fg)}
main{max-width:1248px;margin:0 auto;padding:40px 24px 64px}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:32px;flex-wrap:wrap}
h1{margin:0;font-size:28px;line-height:1.25;font-weight:600;letter-spacing:-.02em}
h2{margin:0 0 4px;font-size:16px;font-weight:600}
.sub{margin:4px 0 0;color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(216px,1fr));gap:16px;margin-bottom:32px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px}
.pad{padding:24px}.stack>*+*{margin-top:16px}
.stat .label{color:var(--muted);font-size:13px}.stat .value{font-size:28px;font-weight:600;letter-spacing:-.02em}
.section{margin-top:32px}.section>.card{overflow:hidden}
.section-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:12px}
.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse}
th{text-align:left;font-weight:500;font-size:12px;color:var(--muted);padding:12px 16px;
border-bottom:1px solid var(--border);background:var(--bg);white-space:nowrap}
td{padding:12px 16px;border-bottom:1px solid var(--border);vertical-align:middle}
tr:last-child td{border-bottom:0}tbody tr:hover{background:var(--hover)}
.primary{font-weight:500}.muted{color:var(--muted)}.mono{font-family:var(--mono);font-size:12px}
.badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;
font-size:12px;font-weight:500;border:1px solid var(--border);color:var(--muted);white-space:nowrap}
.badge.ok{color:var(--ok);background:var(--ok-bg);border-color:transparent}
.badge.warn{color:var(--warn);background:var(--warn-bg);border-color:transparent}
.badge.bad{color:var(--bad);background:var(--bad-bg);border-color:transparent}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:32px;padding:0 12px;
border-radius:6px;border:1px solid var(--border);background:var(--surface);color:var(--fg);
font:500 13px var(--font);cursor:pointer;white-space:nowrap}.btn:hover{background:var(--hover);text-decoration:none}
.btn.primary{background:var(--fg);color:var(--bg);border-color:var(--fg)}.btn.primary:hover{opacity:.88}
.btn.danger{background:var(--bad);color:var(--bad-fg);border-color:var(--bad)}.btn.danger:hover{opacity:.9}
input,select{height:32px;padding:0 12px;border:1px solid var(--border);border-radius:6px;
background:var(--surface);color:var(--fg);font:13px var(--font);min-width:0}
label{display:block;font-size:13px;font-weight:500;margin-bottom:4px}
.field{display:flex;flex-direction:column}.row{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}
.inline{display:inline}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.notice{display:flex;gap:8px;align-items:center;padding:12px 16px;border-radius:8px;margin-bottom:24px;
border:1px solid var(--border);background:var(--surface)}
.notice.ok{border-color:var(--ok);color:var(--ok)}.notice.bad{border-color:var(--bad);color:var(--bad)}
.danger-zone{border-color:var(--bad)}.danger-zone .foot{background:var(--bad-bg)}
.foot{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 24px;
border-top:1px solid var(--border);background:var(--bg);border-radius:0 0 12px 12px;color:var(--muted);font-size:13px}
.empty{padding:48px 24px;text-align:center;color:var(--muted)}
.pager{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 16px;
border-top:1px solid var(--border);color:var(--muted);font-size:13px}
dl.facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(216px,1fr));gap:16px 24px;margin:0}
dl.facts dt{color:var(--muted);font-size:13px}dl.facts dd{margin:0;font-weight:500;word-break:break-word}
.gate{max-width:400px;margin:96px auto;padding:0 24px}.gate .card{padding:32px}
.gate h1{font-size:24px;margin-bottom:8px}.gate form{margin-top:24px}
.gate input{width:100%;height:40px;font-size:16px;letter-spacing:.2em;text-align:center}
.gate .btn{width:100%;height:40px;margin-top:12px}
@media (max-width:640px){.who .email{display:none}main{padding:24px 16px 48px}.bar{padding:0 16px}}
`
