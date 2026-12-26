import type { GeoInput, GeoLookup, GeoPoint } from './types'

const number = (value: string | null | undefined): number | null => {
  if (value === null || value === undefined || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const latitude = (value: string | null | undefined): number | null => {
  const parsed = number(value)
  return parsed !== null && parsed >= -90 && parsed <= 90 ? parsed : null
}

const longitude = (value: string | null | undefined): number | null => {
  const parsed = number(value)
  return parsed !== null && parsed >= -180 && parsed <= 180 ? parsed : null
}

const country = (value: string | null | undefined): string | null => {
  const code = value?.trim().toUpperCase()
  // XX is unknown and T1 is Tor on Cloudflare. Neither is a real country.
  return code && /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1' ? code : null
}

const pointOrNull = (point: GeoPoint): GeoPoint | null =>
  point.country === null && (point.latitude === null || point.longitude === null) ? null : point

/** Header names for {@link headersGeo}. */
export interface GeoHeaderNames {
  readonly country: string
  readonly latitude?: string
  readonly longitude?: string
}

/** Options for {@link cloudflareGeo}. */
export interface CloudflareGeoOptions {
  /**
   * Also read `CF-IPCountry`, `CF-IPLatitude` and `CF-IPLongitude` headers when `request.cf`
   * is not present. Turn this on only behind Cloudflare's proxy, where Cloudflare overwrites
   * those headers so clients cannot spoof them.
   */
  readonly trustHeaders?: boolean | undefined
}

/**
 * Reads the location from request headers your proxy or CDN sets. Only use headers that
 * the proxy overwrites, because a client can send any header it likes.
 * @example
 * headersGeo({ country: 'x-vercel-ip-country', latitude: 'x-vercel-ip-latitude',
 *   longitude: 'x-vercel-ip-longitude' })
 */
export function headersGeo(names: GeoHeaderNames): GeoLookup {
  return ({ headers }: GeoInput): GeoPoint | null => readHeaders(names, headers)
}

function readHeaders(names: GeoHeaderNames, headers: Headers): GeoPoint | null {
  return pointOrNull({
    country: country(headers.get(names.country)),
    latitude: names.latitude ? latitude(headers.get(names.latitude)) : null,
    longitude: names.longitude ? longitude(headers.get(names.longitude)) : null,
  })
}

const CF_HEADERS: GeoHeaderNames = {
  country: 'cf-ipcountry',
  latitude: 'cf-iplatitude',
  longitude: 'cf-iplongitude',
}

interface CfProperties {
  readonly country?: string
  readonly latitude?: string
  readonly longitude?: string
}

/**
 * Cloudflare's free location data: reads `request.cf` on Workers by default. Pass
 * `{ trustHeaders: true }` only when running behind Cloudflare's proxy to also read
 * `CF-IPCountry`, `CF-IPLatitude` and `CF-IPLongitude` headers.
 */
export function cloudflareGeo(options: CloudflareGeoOptions = {}): GeoLookup {
  return (input: GeoInput): GeoPoint | null => {
    const cf = (input.request as { cf?: CfProperties } | undefined)?.cf
    if (cf?.country) {
      return pointOrNull({
        country: country(cf.country),
        latitude: latitude(cf.latitude),
        longitude: longitude(cf.longitude),
      })
    }
    return options.trustHeaders === true ? readHeaders(CF_HEADERS, input.headers) : null
  }
}

const EARTH_RADIUS_KM = 6371
const rad = (degrees: number): number => (degrees * Math.PI) / 180

/** Great-circle distance between two points in km (haversine). */
export function distanceKm(a: GeoPoint, b: GeoPoint): number | null {
  if (a.latitude === null || a.longitude === null) return null
  if (b.latitude === null || b.longitude === null) return null
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}
