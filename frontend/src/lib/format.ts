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
