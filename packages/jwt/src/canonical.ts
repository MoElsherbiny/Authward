import { base64url } from 'jose'

const BASE64URL = /^[A-Za-z0-9_-]+$/

/**
 * True when a compact JWT has exactly three parts, each in its one canonical base64url
 * form. Base64url can carry spare bits in a part's last character, so one signature
 * could otherwise be written several ways, and a deny list keyed on the token text
 * would miss the other spellings.
 */
export function isCanonicalCompactJwt(token: string): boolean {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  return parts.every((part) => {
    if (!BASE64URL.test(part)) return false
    try {
      return base64url.encode(base64url.decode(part)) === part
    } catch {
      return false
    }
  })
}
