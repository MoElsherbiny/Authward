import type { User } from '@authward/core'
import type { AttestationFormat, AuthenticatorSelectionCriteria } from '@simplewebauthn/server'

/** What `signUp.sendLink` gets. */
export interface PasskeySignUpLink {
  readonly email: string
  /** The page of your app that finishes the sign-up, with `?token=` added. */
  readonly url: string
  /** The raw token, for apps that build their own link. */
  readonly token: string
  /**
   * The email already has an account. Send a "you already have an account, sign in instead"
   * message, which only the owner of the inbox sees.
   */
  readonly existingUser: boolean
}

/** Sign-up with a passkey and no password. */
export interface PasskeySignUpOptions {
  /** Emails the link that proves the address. An error is logged and never shows in the answer. */
  readonly sendLink: (data: PasskeySignUpLink, request?: Request) => void | Promise<void>
  /** The page of your app that calls `signUpWithPasskey`, such as `/finish-sign-up`. */
  readonly url: string
  /** Seconds the link works. Default 1800. */
  readonly expiresIn?: number
}

/** What an authenticator showed about itself, for `verifyAttestation`. */
export interface AttestationDetails {
  /** The model of the authenticator, or zeros when it doesn't say. */
  readonly aaguid: string
  /** The attestation format, such as `packed`, or `none`. */
  readonly format: string
  /**
   * True when a certificate chain that ends at a known root backs the AAGUID. Otherwise any
   * software can claim to be any model.
   */
  readonly trusted: boolean
  /** `multiDevice` for a synced passkey, `singleDevice` for one bound to its device. */
  readonly deviceType: string
  readonly userVerified: boolean
  /** The raw attestation object, for checks of your own. */
  readonly attestationObject: Uint8Array
}

/** Options for {@link passkey}. */
export interface PasskeyOptions {
  /**
   * The domain passkeys belong to, such as `example.com`. A passkey works on this domain and
   * its subdomains. Default: the host of `baseURL`, or of the request.
   */
  readonly rpID?: string
  /** The name the passkey prompt shows. Default `appName`. */
  readonly rpName?: string
  /**
   * Origins allowed to use passkeys. Default: the auth origin and `trustedOrigins`. Add an
   * Android app as `android:apk-key-hash:...`.
   */
  readonly origin?: string | readonly string[]
  /**
   * Other sites of yours that share these passkeys, such as `https://example.co.uk`. They are
   * accepted as origins, and `/passkey/related-origins` lists them for the
   * `/.well-known/webauthn` file on the `rpID` domain.
   */
  readonly relatedOrigins?: readonly string[]
  /**
   * Which authenticators to ask for. Default: a discoverable passkey if the device can make
   * one, and the user's PIN, face or fingerprint if it can check one. With `userVerification:
   * 'required'` the server refuses answers without that check.
   */
  readonly authenticatorSelection?: AuthenticatorSelectionCriteria
  /**
   * Ask the authenticator to prove its make and model. The format it answers with is stored as
   * `attestationFormat`. Nothing is refused unless you also set `allowedAaguids` or
   * `verifyAttestation`. Default `none`.
   */
  readonly attestation?: 'none' | 'direct' | 'enterprise'
  /**
   * The only authenticator models that may be registered, by AAGUID. The model must be proven by
   * a certificate chain, so set `attestation` too, and `attestationRoots` for security keys.
   */
  readonly allowedAaguids?: readonly string[]
  /**
   * Root certificates in PEM form, by attestation format, such as `{ packed: [yubicoRoot] }`.
   * Scoped to this plugin instance; `trusted` requires a verified chain to these roots and an
   * X.509 FIDO AAGUID extension (`1.3.6.1.4.1.45724.1.1.4`) binding the attested model.
   */
  readonly attestationRoots?: Readonly<Partial<Record<AttestationFormat, readonly string[]>>>
  /** Decides whether an authenticator may be registered. Return false to refuse it. */
  readonly verifyAttestation?: (details: AttestationDetails) => boolean | Promise<boolean>
  /** Lets people sign up with an email link and a passkey, with no password. Off unless set. */
  readonly signUp?: PasskeySignUpOptions
  /** Milliseconds the browser prompt waits. Default 60000. */
  readonly timeout?: number
  /** Seconds a registration or sign-in challenge works. Default 300. */
  readonly challengeExpiresIn?: number
  /** Most passkeys one user can have. Default 20. */
  readonly maxPasskeys?: number
}

/** Options with defaults filled in. */
export interface ResolvedPasskey {
  readonly rpID: string | undefined
  readonly rpName: string | undefined
  readonly origin: readonly string[] | undefined
  readonly relatedOrigins: readonly string[]
  readonly authenticatorSelection: AuthenticatorSelectionCriteria
  readonly attestation: 'none' | 'direct' | 'enterprise'
  readonly allowedAaguids: ReadonlySet<string> | null
  readonly attestationRoots: NonNullable<PasskeyOptions['attestationRoots']>
  readonly verifyAttestation: PasskeyOptions['verifyAttestation']
  readonly signUp: Required<PasskeySignUpOptions> | null
  readonly timeout: number
  readonly challengeExpiresIn: number
  readonly maxPasskeys: number
}

/** A stored passkey. The public key and counter never leave the server. */
export interface PasskeyRow {
  readonly id: string
  readonly userId: string
  readonly name: string | null
  readonly credentialId: string
  /** SHA-256 of `credentialId`, which can be too long for a unique column. */
  readonly credentialIdHash: string
  /** The user handle inside the passkey, base64url. The same for all passkeys of a user. */
  readonly userHandle: string
  readonly attestationFormat: string | null
  readonly publicKey: string
  readonly counter: number
  readonly deviceType: string
  readonly backedUp: boolean
  readonly transports: string | null
  readonly aaguid: string | null
  readonly createdAt: Date
  readonly lastUsedAt: Date | null
  readonly [key: string]: unknown
}

/** A passkey as the user sees it. */
export interface Passkey {
  readonly id: string
  readonly name: string | null
  /** `multiDevice` passkeys sync between devices, `singleDevice` ones live on one key. */
  readonly deviceType: string
  readonly backedUp: boolean
  readonly transports: readonly string[]
  readonly aaguid: string | null
  readonly createdAt: Date
  readonly lastUsedAt: Date | null
}

/** What a challenge was made for. */
export type ChallengePurpose =
  'register' | 'register-auto' | 'sign-up' | 'sign-in' | 'two-factor' | 'step-up'

/** The signed-in user, as plugins read it. */
export type AnyUser = User & Record<string, unknown>
