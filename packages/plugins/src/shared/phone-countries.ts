import { AuthwardError } from '@authward/core'

/** Numbers a country covers: any of `starts`, except those that begin with one of `not`. */
interface NumberRange {
  readonly starts: readonly string[]
  readonly not: readonly string[]
}

const list = (text: string): string[] => text.split(' ')
const under = (code: string, areas: string): string[] => list(areas).map((area) => code + area)

/** Places outside the US and Canada that share +1. Many are common toll fraud targets. */
const NANP: Readonly<Record<string, string>> = {
  AG: '268',
  AI: '264',
  AS: '684',
  BB: '246',
  BM: '441',
  BS: '242',
  DM: '767',
  DO: '809 829 849',
  GD: '473',
  GU: '671',
  JM: '658 876',
  KN: '869',
  KY: '345',
  LC: '758',
  MP: '670',
  MS: '664',
  PR: '787 939',
  SX: '721',
  TC: '649',
  TT: '868',
  VC: '784',
  VG: '284',
  VI: '340',
}
/** Premium-rate +1 numbers. */
const PREMIUM_US = '900'
const CANADA =
  '204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 460 468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905 942'

/** Crown dependencies that share +44, by the start of their numbers. */
const CROWN: Readonly<Record<string, string>> = {
  GG: '1481 7781 7839 79111 79117',
  IM: '1624 74576 7524 7624 7924',
  JE: '1534 7509 77003 77007 77008 7797 7829 7937',
}
/** UK personal numbers, which cost far more than a mobile. */
const PERSONAL_UK = '70'

/** Every other country with a calling code, as ISO code and calling code. */
const CODES = list(
  'AC247 AD376 AE971 AF93 AL355 AM374 AO244 AR54 AT43 AU61 AW297 AZ994 BA387 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BN673 BO591 BR55 BT975 BW267 BY375 BZ501 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CY357 CZ420 DE49 DJ253 DK45 DZ213 EC593 EE372 EG20 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GE995 GF594 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IN91 IO246 IQ964 IR98 IS354 IT39 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KP850 KR82 KW965 LA856 LB961 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MQ596 MR222 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 NL31 NO47 NP977 NR674 NU683 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SH290 SI386 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SY963 SZ268 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 TR90 TV688 TW886 TZ255 UA380 UG256 UY598 UZ998 VE58 VN84 VU678 WF681 WS685 XK383 YE967 ZA27 ZM260 ZW263',
)

const CARIBBEAN = Object.values(NANP).flatMap((areas) => under('1', areas))
const CROWN_STARTS = Object.values(CROWN).flatMap((areas) => under('44', areas))
const US_AND_CANADA: NumberRange = { starts: ['1'], not: [...CARIBBEAN, `1${PREMIUM_US}`] }
const BRITAIN: NumberRange = { starts: ['44'], not: [...CROWN_STARTS, `44${PERSONAL_UK}`] }

const COUNTRIES: ReadonlyMap<string, NumberRange> = new Map<string, NumberRange>([
  ...CODES.map((entry): [string, NumberRange] => [
    entry.slice(0, 2),
    { starts: [entry.slice(2)], not: [] },
  ]),
  ...Object.entries(NANP).map(([iso, areas]): [string, NumberRange] => [
    iso,
    { starts: under('1', areas), not: [] },
  ]),
  ...Object.entries(CROWN).map(([iso, areas]): [string, NumberRange] => [
    iso,
    { starts: under('44', areas), not: [] },
  ]),
  ['US', { starts: ['1'], not: [...US_AND_CANADA.not, ...under('1', CANADA)] }],
  ['CA', { starts: under('1', CANADA), not: [] }],
  ['GB', BRITAIN],
  ['RU', { starts: ['7'], not: ['76', '77'] }],
  ['KZ', { starts: ['76', '77'], not: [] }],
])

function rangeOf(entry: string): NumberRange {
  if (entry === '+1') return US_AND_CANADA
  if (entry === '+44') return BRITAIN
  if (/^\+[1-9]\d{0,14}$/.test(entry)) return { starts: [entry.slice(1)], not: [] }
  const country = COUNTRIES.get(entry)
  if (country) return country
  throw new AuthwardError('INVALID_OPTIONS', {
    message: `phoneNumber: allowedCountries has "${entry}". Use a code such as "US" or "+44".`,
  })
}

/**
 * Builds the check behind `allowedCountries`. Entries are two-letter country codes, or number
 * prefixes. `+1` and `+44` leave out the places and premium numbers that only share the code;
 * list those by their own country code or a longer prefix.
 * @throws AuthwardError INVALID_OPTIONS for an entry that is neither
 */
export function countryFilter(entries: readonly string[]): (number: string) => boolean {
  const ranges = entries.map(rangeOf)
  return (number) => {
    const digits = number.slice(1)
    const startsWithAny = (starts: readonly string[]) => starts.some((s) => digits.startsWith(s))
    return ranges.some(({ starts, not }) => startsWithAny(starts) && !startsWithAny(not))
  }
}
