/** Options for {@link trustedDevices}. */
export interface TrustedDevicesOptions {
  /** Days a device stays trusted. Default 30. */
  readonly days?: number
  /** Devices one user can trust at once. The oldest is dropped past this. Default 10. */
  readonly maxPerUser?: number
}

/** Options with defaults filled in. */
export interface ResolvedTrustedDevices {
  readonly days: number
  readonly maxPerUser: number
}

/** One `trustedDevice` row. */
export interface TrustedDeviceRow {
  readonly id: string
  readonly userId: string
  /** Hash of the token in the device's cookie. */
  readonly tokenHash: string
  /** Changes with the password, email or second factor, which ends the trust. */
  readonly securityStamp: string | null
  readonly userAgent: string | null
  readonly ipAddress: string | null
  readonly lastUsedAt: Date
  readonly expiresAt: Date
  readonly createdAt: Date
  readonly [key: string]: unknown
}

/** A trusted device as `list` returns it. */
export interface TrustedDevice {
  readonly id: string
  readonly userAgent: string | null
  readonly ipAddress: string | null
  readonly createdAt: Date
  readonly lastUsedAt: Date
  readonly expiresAt: Date
  /** True for the device making this request. */
  readonly current: boolean
}
