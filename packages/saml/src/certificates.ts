import { X509Certificate } from 'node:crypto'
import { samlError } from './errors'

const BODY = /^[A-Za-z0-9+/=]+$/

/** The base64 body of a PEM certificate or of a bare base64 one, with no spaces. */
function bodyOf(text: string): string {
  return text
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\s+/g, '')
}

/** Wraps a base64 body as PEM, 64 characters a line. */
function toPem(body: string): string {
  const lines = body.match(/.{1,64}/g) ?? []
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----`
}

/**
 * Checks that a certificate parses as X.509 and returns it as tidy PEM. A certificate
 * holding a private key, or anything that is not one certificate, is refused.
 * @throws AuthwardError SAML_INVALID_CERTIFICATE
 */
export function normalizeCertificate(text: string): string {
  if (/PRIVATE KEY/.test(text)) throw samlError('SAML_INVALID_CERTIFICATE')
  const body = bodyOf(text)
  if (body.length < 100 || !BODY.test(body)) throw samlError('SAML_INVALID_CERTIFICATE')
  const pem = toPem(body)
  try {
    new X509Certificate(pem)
  } catch {
    throw samlError('SAML_INVALID_CERTIFICATE')
  }
  return pem
}

/** {@link normalizeCertificate} for each, with repeats removed. */
export function normalizeCertificates(list: readonly string[]): string[] {
  return [...new Set(list.map(normalizeCertificate))]
}

/** When a certificate stops being valid, for the admin screens. */
export function certificateExpiry(pem: string): Date | null {
  try {
    return new Date(new X509Certificate(pem).validTo)
  } catch {
    return null
  }
}
