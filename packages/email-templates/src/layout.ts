import { escapeHtml } from './escape'

/** The already-filled parts of one email. Every string is plain text, not HTML. */
export interface EmailParts {
  readonly lang: string
  readonly dir: 'ltr' | 'rtl'
  readonly fontFamily: string
  readonly color: string
  readonly logoUrl: string | undefined
  readonly appName: string
  readonly preheader: string
  readonly heading: string
  readonly greeting: string
  readonly paragraphs: readonly string[]
  readonly action: { readonly label: string; readonly url: string } | undefined
  readonly linkFallback: string
  readonly code: string | undefined
  readonly expiry: string | undefined
  readonly footnote: string | undefined
  readonly footer: string
}

const P = 'margin:0 0 16px;font-size:15px;line-height:24px;color:#27272a;'

function paragraph(text: string, style = P): string {
  return `<p style="${style}">${escapeHtml(text)}</p>`
}

function button(parts: EmailParts): string {
  if (!parts.action) return ''
  const href = escapeHtml(parts.action.url)
  const style = `display:inline-block;padding:12px 24px;border-radius:8px;background:${parts.color};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;`
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td>`,
    `<a href="${href}" target="_blank" rel="noopener noreferrer" style="${style}">${escapeHtml(parts.action.label)}</a>`,
    '</td></tr></table>',
    paragraph(parts.linkFallback, `${P}font-size:13px;color:#71717a;`),
    `<p dir="ltr" style="${P}font-size:13px;word-break:break-all;"><a href="${href}" style="color:${parts.color};">${href}</a></p>`,
  ].join('')
}

function codeBlock(code: string | undefined): string {
  if (!code) return ''
  const style =
    'margin:8px 0 24px;padding:16px;border-radius:8px;background:#f4f4f5;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:6px;text-align:center;color:#18181b;'
  return `<p dir="ltr" style="${style}">${escapeHtml(code)}</p>`
}

function logo(parts: EmailParts): string {
  if (!parts.logoUrl) return ''
  const src = escapeHtml(parts.logoUrl)
  return `<img src="${src}" alt="${escapeHtml(parts.appName)}" height="32" style="display:block;height:32px;margin:0 0 24px;border:0;">`
}

/** Builds the HTML body: a table layout with inline styles that works in common inboxes. */
export function renderHtml(parts: EmailParts): string {
  const align = parts.dir === 'rtl' ? 'right' : 'left'
  const font = escapeHtml(parts.fontFamily)
  const preheader = `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(parts.preheader)}</div>`
  const content = [
    logo(parts),
    `<h1 style="margin:0 0 24px;font-size:22px;line-height:30px;color:#18181b;">${escapeHtml(parts.heading)}</h1>`,
    paragraph(parts.greeting),
    ...parts.paragraphs.map((text) => paragraph(text)),
    codeBlock(parts.code),
    button(parts),
    parts.expiry ? paragraph(parts.expiry, `${P}color:#52525b;`) : '',
    parts.footnote ? paragraph(parts.footnote, `${P}font-size:13px;color:#71717a;`) : '',
  ].join('')
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtml(parts.lang)}" dir="${parts.dir}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(parts.heading)}</title></head>`,
    `<body dir="${parts.dir}" style="margin:0;padding:0;background:#f4f4f5;font-family:${font};">`,
    preheader,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="${parts.dir}" style="background:#f4f4f5;"><tr><td align="center" style="padding:32px 16px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;"><tr><td style="padding:32px;text-align:${align};">`,
    content,
    '</td></tr></table>',
    `<p style="margin:16px 0 0;font-size:12px;color:#a1a1aa;text-align:center;">${escapeHtml(parts.footer)}</p>`,
    '</td></tr></table></body></html>',
  ].join('')
}

/** Builds the plain-text body, with the link on a line of its own. */
export function renderText(parts: EmailParts): string {
  const lines = [parts.heading, '', parts.greeting, '', ...parts.paragraphs.flatMap((p) => [p, ''])]
  if (parts.code) lines.push(parts.code, '')
  if (parts.action) lines.push(`${parts.action.label}:`, parts.action.url, '')
  if (parts.expiry) lines.push(parts.expiry, '')
  if (parts.footnote) lines.push(parts.footnote, '')
  lines.push('--', parts.footer)
  return lines.join('\n')
}
