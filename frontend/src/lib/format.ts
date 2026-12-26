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
