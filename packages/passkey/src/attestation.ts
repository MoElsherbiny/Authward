import type { VerifiedRegistrationResponse } from '@simplewebauthn/server'
import {
  convertAAGUIDToString,
  convertCertBufferToPEM,
  decodeAttestationObject,
  getCertificateInfo,
  validateCertificatePath,
} from '@simplewebauthn/server/helpers'
import { passkeyError } from './errors'
import type { ResolvedPasskey } from './types'

type Info = NonNullable<VerifiedRegistrationResponse['registrationInfo']>

/** FIDO2 X.509 extension OID binding an attestation leaf certificate to one AAGUID. */
const FIDO_AAGUID_OID = '1.3.6.1.4.1.45724.1.1.4'
const ZERO_AAGUID = '00000000-0000-0000-0000-000000000000'

/**
 * Checks that the leaf attestation certificate carries a single non-critical FIDO AAGUID
 * extension (`1.3.6.1.4.1.45724.1.1.4`) whose 16-byte DER OCTET STRING matches `expected`.
 */
function bindsAaguid(leafCert: Uint8Array<ArrayBuffer>, expected: string): boolean {
  const normalized = expected.toLowerCase()
  if (normalized === ZERO_AAGUID) return false
  let extensions: ReturnType<
    typeof getCertificateInfo
  >['parsedCertificate']['tbsCertificate']['extensions']
  try {
    extensions = getCertificateInfo(leafCert).parsedCertificate.tbsCertificate.extensions
  } catch {
    return false
  }
  const matches = extensions?.filter((ext) => ext.extnID === FIDO_AAGUID_OID)
  if (matches?.length !== 1) return false
  const [ext] = matches
  if (!ext || ext.critical) return false
  const der = new Uint8Array(ext.extnValue.buffer)
  // ASN.1 DER OCTET STRING of 16 bytes: tag 0x04, length 0x10, 16-byte AAGUID.
  if (der.length !== 18 || der[0] !== 0x04 || der[1] !== 0x10) return false
  return convertAAGUIDToString(der.slice(2)).toLowerCase() === normalized
}

/**
 * Whether the claimed authenticator model is cryptographically proven against this instance's
 * configured roots: the leaf cert must bind `info.aaguid` via `id-fido-gen-ce-aaguid` and the
 * `x5c` chain must validate locally against `settings.attestationRoots[info.fmt]`.
 */
async function isTrusted(settings: ResolvedPasskey, info: Info): Promise<boolean> {
  if (info.fmt === 'none') return false
  const roots = settings.attestationRoots[info.fmt]
  if (!roots || roots.length === 0) return false
  let chain: Uint8Array<ArrayBuffer>[] | undefined
  try {
    const decoded = decodeAttestationObject(info.attestationObject)
    if (decoded.get('fmt') !== info.fmt) return false
    chain = decoded.get('attStmt').get('x5c')
  } catch {
    return false
  }
  const leaf = chain?.[0]
  if (!chain || !leaf || !bindsAaguid(leaf, info.aaguid)) return false
  const pemChain = chain.map((cert) => convertCertBufferToPEM(cert))
  return validateCertificatePath(pemChain, [...roots]).catch(() => false)
}

/**
 * Applies `allowedAaguids` and `verifyAttestation` to a verified registration.
 * @throws AuthwardError PASSKEY_NOT_ALLOWED
 */
export async function checkAttestation(settings: ResolvedPasskey, info: Info): Promise<void> {
  const { allowedAaguids, verifyAttestation } = settings
  if (!allowedAaguids && !verifyAttestation) return
  const trusted = await isTrusted(settings, info)
  if (allowedAaguids && !(trusted && allowedAaguids.has(info.aaguid.toLowerCase())))
    throw passkeyError('PASSKEY_NOT_ALLOWED')
  const allowed = await verifyAttestation?.({
    aaguid: info.aaguid,
    format: info.fmt,
    trusted,
    deviceType: info.credentialDeviceType,
    userVerified: info.userVerified,
    attestationObject: info.attestationObject,
  })
  if (allowed === false) throw passkeyError('PASSKEY_NOT_ALLOWED')
}
