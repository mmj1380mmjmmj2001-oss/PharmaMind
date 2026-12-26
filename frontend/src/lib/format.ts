/** Small Persian formatting and input helpers shared by the interface. */

const persianDigits = '۰۱۲۳۴۵۶۷۸۹'
const englishDigits = '0123456789'

/** Convert Latin digits in a string or number to Persian digits. */
export function toPersianDigits(value: string | number): string {
  return String(value).replace(/\d/g, (digit) => persianDigits[Number(digit)])
}

/** Convert Persian and Arabic-Indic digits to Latin digits. */
export function toEnglishDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => englishDigits[persianDigits.indexOf(digit)])
    .replace(/[٠-٩]/g, (digit) => englishDigits['٠١٢٣٤٥٦٧٨٩'.indexOf(digit)])
}

/**
 * Normalize an Iranian mobile number to the canonical 09xxxxxxxxx form.
 * Returns null when the value is not a valid Iranian mobile number.
 */
export function normalizeIranianMobile(value: string): string | null {
  let normalized = toEnglishDigits(value).replace(/[\s\-()]/g, '')

  if (normalized.startsWith('+98')) {
    normalized = `0${normalized.slice(3)}`
  } else if (normalized.startsWith('0098')) {
    normalized = `0${normalized.slice(4)}`
  } else if (normalized.startsWith('98') && normalized.length === 12) {
    normalized = `0${normalized.slice(2)}`
  } else if (normalized.startsWith('9') && normalized.length === 10) {
    normalized = `0${normalized}`
  }

  return /^09\d{9}$/.test(normalized) ? normalized : null
}

/** Format a mobile number as 0912 345 6789 for easier reading. */
export function formatMobileForDisplay(mobileNumber: string): string {
  if (!/^09\d{9}$/.test(mobileNumber)) {
    return toPersianDigits(mobileNumber)
  }
  return toPersianDigits(
    `${mobileNumber.slice(0, 4)} ${mobileNumber.slice(4, 7)} ${mobileNumber.slice(7)}`,
  )
}

/** Format a date using the Persian (Jalali) calendar. */
export function formatJalaliDate(date: Date): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/** Format a whole number with Persian digits and thousands separators. */
export function formatNumber(value: number): string {
  return toPersianDigits(value.toLocaleString('en-US')).replace(/,/g, '٬')
}

export type ParsedNumber =
  | { valid: true; value: number | null }
  | { valid: false }

const MAX_TOMAN_AMOUNT = 100_000_000_000_000
const MAX_REORDER_POINT = 1_000_000

/**
 * Parse a user-entered toman amount into whole Iranian rials (IRR).
 * Empty input is valid and means "no price". Persian/Arabic digits and
 * thousands separators are accepted. Values must be non-negative integers.
 */
export function parseTomanToIrr(input: string): ParsedNumber {
  const normalized = toEnglishDigits(input).replace(/[,٬\s]/g, '')

  if (!normalized) {
    return { valid: true, value: null }
  }
  if (!/^\d+$/.test(normalized)) {
    return { valid: false }
  }

  const toman = Number(normalized)
  if (!Number.isSafeInteger(toman) || toman > MAX_TOMAN_AMOUNT) {
    return { valid: false }
  }

  return { valid: true, value: toman * 10 }
}

/** Format a stored IRR amount for display in toman, e.g. ۱۲۵٬۰۰۰. */
export function formatIrrAsToman(irr: number): string {
  return formatNumber(Math.trunc(irr / 10))
}

/** Convert a stored IRR amount to a plain Persian-digit toman value for inputs. */
export function formatIrrToTomanInput(irr: number | null): string {
  if (irr === null) {
    return ''
  }
  return toPersianDigits(Math.trunc(irr / 10))
}

/** Parse an optional non-negative integer such as a reorder point. */
export function parseNonNegativeInteger(
  input: string,
  maximum: number,
): ParsedNumber {
  const normalized = toEnglishDigits(input).replace(/[,٬\s]/g, '')

  if (!normalized) {
    return { valid: true, value: null }
  }
  if (!/^\d+$/.test(normalized)) {
    return { valid: false }
  }

  const value = Number(normalized)
  if (!Number.isSafeInteger(value) || value > maximum) {
    return { valid: false }
  }

  return { valid: true, value }
}

export const reorderPointMaximum = MAX_REORDER_POINT

export type ParsedBarcode = { valid: true; barcode: string | null } | { valid: false }

export const maxStockQuantity = 1_000_000

export type ParsedSignedNumber = { valid: true; value: number } | { valid: false }

/**
 * Parse a signed whole number for stock adjustments. Persian/Arabic digits,
 * thousands separators, spaces, a leading +, and a leading - are accepted.
 */
export function parseSignedInteger(input: string, maximum: number): ParsedSignedNumber {
  let normalized = toEnglishDigits(input)
    .replace(/[−–—]/g, '-')
    .replace(/[,٬\s]/g, '')

  // In a right-to-left window a minus typed after the digits ("۳-") should
  // still mean a decrease.
  if (/^\d+-$/.test(normalized)) {
    normalized = `-${normalized.slice(0, -1)}`
  }

  if (!/^[+-]?\d+$/.test(normalized)) {
    return { valid: false }
  }

  const negative = normalized.startsWith('-')
  const digits = normalized.replace(/^[+-]/, '')
  const magnitude = Number(digits)

  if (!Number.isSafeInteger(magnitude) || magnitude > maximum) {
    return { valid: false }
  }

  return { valid: true, value: negative && magnitude !== 0 ? -magnitude : magnitude }
}

/** Format a signed stock change with Persian digits, e.g. +۵ or −۳. */
export function formatSignedNumber(value: number): string {
  if (value === 0) {
    return formatNumber(0)
  }
  return `${value > 0 ? '+' : '−'}${formatNumber(Math.abs(value))}`
}

export const jalaliMonths = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const

export type JalaliDateParts = { jy: number; jm: number; jd: number }
type GregorianDateParts = { gy: number; gm: number; gd: number }
type JalaliYearInfo = { leap: number; gy: number; march: number }

// Jalaali conversion algorithm (jalaali-js, Borkowski), verified against the
// browser's Persian calendar for every day from 1300 SH through 1500 SH.
const JALALI_BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
  2262, 2324, 2394, 2456, 3178,
]

function divide(a: number, b: number): number {
  return Math.trunc(a / b)
}

function modulo(a: number, b: number): number {
  return a - Math.trunc(a / b) * b
}

function jalaliYearInfo(jy: number, withoutLeap: boolean): JalaliYearInfo {
  const breakCount = JALALI_BREAKS.length
  const gy = jy + 621
  let leapJ = -14
  let jp = JALALI_BREAKS[0]
  let jump = 0
  let leap = -1

  if (jy < jp || jy >= JALALI_BREAKS[breakCount - 1]) {
    throw new Error(`Invalid Jalali year ${jy}`)
  }

  for (let i = 1; i < breakCount; i += 1) {
    const jm = JALALI_BREAKS[i]
    jump = jm - jp
    if (jy < jm) break
    leapJ = leapJ + divide(jump, 33) * 8 + divide(modulo(jump, 33), 4)
    jp = jm
  }

  let n = jy - jp
  leapJ = leapJ + divide(n, 33) * 8 + divide(modulo(n, 33) + 3, 4)
  if (modulo(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1
  }

  const leapG = divide(gy, 4) - divide((divide(gy, 100) + 1) * 3, 4) - 150
  const march = 20 + leapJ - leapG

  if (!withoutLeap) {
    if (jump - n < 6) {
      n = n - jump + divide(jump + 4, 33) * 33
    }
    leap = modulo(modulo(n + 1, 33) - 1, 4)
    if (leap === -1) {
      leap = 4
    }
  }

  return { leap, gy, march }
}

function gregorianToDayNumber(gy: number, gm: number, gd: number): number {
  let day =
    divide((gy + divide(gm - 8, 6) + 100100) * 1461, 4) +
    divide(153 * modulo(gm + 9, 12) + 2, 5) +
    gd -
    34840408
  day =
    day -
    divide(divide(gy + 100100 + divide(gm - 8, 6), 100) * 3, 4) +
    752
  return day
}

function dayNumberToGregorian(jdn: number): GregorianDateParts {
  let j = 4 * jdn + 139361631
  j = j + divide(divide(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
  const i = divide(modulo(j, 1461), 4) * 5 + 308
  const gd = divide(modulo(i, 153), 5) + 1
  const gm = modulo(divide(i, 153), 12) + 1
  const gy = divide(j, 1461) - 100100 + divide(8 - gm, 6)
  return { gy, gm, gd }
}

function jalaliToDayNumber(jy: number, jm: number, jd: number): number {
  const info = jalaliYearInfo(jy, true)
  return (
    gregorianToDayNumber(info.gy, 3, info.march) +
    (jm - 1) * 31 -
    divide(jm, 7) * (jm - 7) +
    jd -
    1
  )
}

function dayNumberToJalali(jdn: number): JalaliDateParts {
  const gy = dayNumberToGregorian(jdn).gy
  let jy = gy - 621
  const info = jalaliYearInfo(jy, false)
  const jdn1f = gregorianToDayNumber(gy, 3, info.march)
  let k = jdn - jdn1f

  if (k >= 0) {
    if (k <= 185) {
      return { jy, jm: 1 + divide(k, 31), jd: modulo(k, 31) + 1 }
    }
    k -= 186
  } else {
    jy -= 1
    k += 179
    if (info.leap === 1) {
      k += 1
    }
  }

  return { jy, jm: 7 + divide(k, 30), jd: modulo(k, 30) + 1 }
}

export function gregorianToJalali(gy: number, gm: number, gd: number): JalaliDateParts {
  return dayNumberToJalali(gregorianToDayNumber(gy, gm, gd))
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): GregorianDateParts {
  return dayNumberToGregorian(jalaliToDayNumber(jy, jm, jd))
}

export function isJalaliLeapYear(jy: number): boolean {
  return jalaliYearInfo(jy, false).leap === 0
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31
  if (jm <= 11) return 30
  return isJalaliLeapYear(jy) ? 30 : 29
}

/** Convert a Jalali calendar date to an ISO calendar date (YYYY-MM-DD). */
export function jalaliDateToIso(jy: number, jm: number, jd: number): string | null {
  if (
    !Number.isInteger(jy) ||
    !Number.isInteger(jm) ||
    !Number.isInteger(jd) ||
    jm < 1 ||
    jm > 12 ||
    jd < 1
  ) {
    return null
  }

  try {
    if (jd > jalaliMonthLength(jy, jm)) {
      return null
    }
    const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd)
    return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`
  } catch {
    return null
  }
}

/** Today's date in Tehran expressed as Jalali calendar parts. */
export function tehranTodayJalali(): JalaliDateParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value.replace(/[^\d]/g, ''))

  return gregorianToJalali(part('year'), part('month'), part('day'))
}

/** True when the Jalali calendar date is before today in Tehran. */
export function isJalaliDateBeforeToday(jy: number, jm: number, jd: number): boolean {
  const today = tehranTodayJalali()
  if (jy !== today.jy) return jy < today.jy
  if (jm !== today.jm) return jm < today.jm
  return jd < today.jd
}

/** Format an ISO calendar date (YYYY-MM-DD) as a Jalali date such as ۱۵ شهریور ۱۴۰۷. */
export function formatExpiryJalali(isoDate: string): string {
  const [gy, gm, gd] = isoDate.split('-').map(Number)
  if (![gy, gm, gd].every(Number.isFinite)) {
    return isoDate
  }
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd)
  return `${toPersianDigits(jd)} ${jalaliMonths[jm - 1]} ${toPersianDigits(jy)}`
}

/** Format a timestamp in Jalali with Tehran date and time for history rows. */
export function formatJalaliDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/**
 * Normalize an optional barcode. Empty input means "no barcode"; otherwise
 * spaces and dashes are removed and 4..64 digits are required.
 */
export function parseBarcodeInput(input: string): ParsedBarcode {
  const normalized = toEnglishDigits(input).replace(/[\s-]/g, '')

  if (!normalized) {
    return { valid: true, barcode: null }
  }
  if (!/^\d{4,64}$/.test(normalized)) {
    return { valid: false }
  }

  return { valid: true, barcode: normalized }
}
