import type { InvitationEmailData } from './types'

/** A ready-to-send invitation email. */
export interface InvitationEmail {
  readonly subject: string
  readonly text: string
  readonly html: string
}

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const singleLine = (value: string): string =>
  value
    .replaceAll('\0', '')
    .replace(/[\r\n]+/g, ' ')
    .trim()

/**
 * A plain invitation email with a text and an HTML part. Every value is escaped, so
 * organization and inviter names can't inject markup.
 * @example
 * sendInvitationEmail: async (data) => {
 *   const { subject, text, html } = invitationEmail(data, { appName: 'Acme' })
 *   await mailer.send({ to: data.email, subject, text, html })
 * }
 */
export function invitationEmail(
  data: InvitationEmailData,
  options: { readonly appName?: string } = {},
): InvitationEmail {
  const org = singleLine(data.organization.name)
  const who = singleLine(data.inviter.name || data.inviter.email)
  const appName = options.appName ? singleLine(options.appName) : ''
  const app = appName ? ` on ${appName}` : ''
  const days = Math.max(1, Math.round((data.expiresAt.getTime() - Date.now()) / 86_400_000))
  const expiry = `This invitation expires in ${days} day${days === 1 ? '' : 's'}.`
  const ignore = 'If you did not expect it, you can ignore this email.'
  const subject = singleLine(`${who} invited you to join ${org}${app}`)
  const text = `${subject}.\n\nAccept the invitation: ${data.url}\n\n${expiry} ${ignore}\n`
  const html = [
    '<!doctype html><html><body style="font:16px/1.5 system-ui,sans-serif;color:#111">',
    `<p>${escapeHtml(who)} invited you to join <strong>${escapeHtml(org)}</strong>${escapeHtml(app)} as ${escapeHtml(data.role)}.</p>`,
    `<p><a href="${escapeHtml(data.url)}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:6px;text-decoration:none">Accept invitation</a></p>`,
    `<p style="color:#555;font-size:14px">${expiry} ${ignore}</p>`,
    '</body></html>',
  ].join('')
  return { subject, text, html }
}
