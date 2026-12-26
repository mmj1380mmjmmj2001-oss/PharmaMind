import {
  AlertTriangle,
  CalendarClock,
  Clock3,
  Handshake,
  Info,
  LoaderCircle,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Store,
  Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

import { useAuth } from '../auth/useAuth'
import FormAlert from '../components/FormAlert'
import FormNotice from '../components/FormNotice'
import WorkspaceShell from '../components/WorkspaceShell'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/StateBlocks'
import {
  ApiError,
  createInquiry,
  createMarketplaceListing,
  listInquiries,
  listMarketplaceListings,
  listMyListings,
  updateInquiry,
  updateMarketplaceListing,
} from '../lib/api'
import type {
  InquiryScope,
  InquiryStatus,
  InquiryTargetStatus,
  ListingCreatePayload,
  ListingStatus,
  ListingStatusFilter,
  ListingUpdatePayload,
  MarketplaceInquiry,
  MarketplaceListing,
} from '../lib/api'
import {
  formatExpiryJalali,
  formatIrrAsToman,
  formatJalaliDateTime,
  formatNumber,
  gregorianToJalali,
  isJalaliDateBeforeToday,
  jalaliDateToIso,
  jalaliMonthLength,
  jalaliMonths,
  parseNonNegativeInteger,
  parseTomanToIrr,
  tehranTodayJalali,
  toPersianDigits,
} from '../lib/format'
import { inputClass } from '../lib/styles'

type TabKey = 'browse' | 'mine' | 'inquiries'

type JalaliParts = { jy: string; jm: string; jd: string }

const emptyJalali: JalaliParts = { jy: '', jm: '', jd: '' }

const selectClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-50'

const textareaClass =
  'block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-50'

const secondaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

const primaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-900/15 transition hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

const inquiryStatusLabels: Record<InquiryStatus, string> = {
  pending: 'در انتظار بررسی',
  accepted: 'پذیرفته‌شده',
  declined: 'ردشده',
  withdrawn: 'پس گرفته‌شده',
}

const inquiryStatusTones: Record<InquiryStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-600/10',
  accepted: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
  declined: 'bg-rose-50 text-rose-700 ring-rose-600/10',
  withdrawn: 'bg-slate-100 text-slate-600 ring-slate-600/10',
}

const listingStatusLabels: Record<ListingStatus, string> = {
  active: 'فعال',
  closed: 'بسته‌شده',
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function trimOrNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function FieldLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-bold text-slate-700">
      {children}
    </label>
  )
}

function PriceDisclaimer() {
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-6 text-amber-900">
      <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
      <span>
        قیمت‌ها و مقدارهای آگهی‌ها توسط خود فروشنده اعلام شده و <strong>تأییدنشده</strong> است.
        بازارگاه فقط برای معرفی مازاد موجودی بین داروخانه‌هاست؛ پرداخت درون‌برنامه‌ای، تضمین
        مالی، ارسال خودکار و تغییر موجودی انجام نمی‌شود و توافق نهایی بر عهده دو داروخانه است.
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Expiry date picker (optional Jalali date)
// ---------------------------------------------------------------------------

function ExpiryPicker({
  idPrefix,
  value,
  disabled,
  onChange,
}: {
  idPrefix: string
  value: JalaliParts
  disabled?: boolean
  onChange: (next: JalaliParts) => void
}) {
  const today = tehranTodayJalali()
  const years = Array.from({ length: 11 }, (_, index) => today.jy + index)
  const hasMonth = value.jy !== '' && value.jm !== ''
  const dayCount = hasMonth ? jalaliMonthLength(Number(value.jy), Number(value.jm)) : 31
  const days = Array.from({ length: dayCount }, (_, index) => index + 1)

  function change(part: keyof JalaliParts, nextValue: string) {
    const next = { ...value, [part]: nextValue }
    if (next.jy && next.jm && next.jd) {
      const allowed = jalaliMonthLength(Number(next.jy), Number(next.jm))
      if (Number(next.jd) > allowed) {
        next.jd = ''
      }
    }
    onChange(next)
  }

  return (
    <div className="grid grid-cols-3 gap-2">
      <div>
        <select
          id={`${idPrefix}-year`}
          aria-label="سال انقضا"
          value={value.jy}
          disabled={disabled}
          onChange={(event) => change('jy', event.target.value)}
          className={selectClass}
        >
          <option value="">سال</option>
          {years.map((year) => (
            <option key={year} value={String(year)}>
              {toPersianDigits(year)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <select
          id={`${idPrefix}-month`}
          aria-label="ماه انقضا"
          value={value.jm}
          disabled={disabled}
          onChange={(event) => change('jm', event.target.value)}
          className={selectClass}
        >
          <option value="">ماه</option>
          {jalaliMonths.map((month, index) => (
            <option key={month} value={String(index + 1)}>
              {month}
            </option>
          ))}
        </select>
      </div>
      <div>
        <select
          id={`${idPrefix}-day`}
          aria-label="روز انقضا"
          value={value.jd}
          disabled={disabled}
          onChange={(event) => change('jd', event.target.value)}
          className={selectClass}
        >
          <option value="">روز</option>
          {days.map((day) => (
            <option key={day} value={String(day)}>
              {toPersianDigits(day)}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

function expiryPartsToIso(
  parts: JalaliParts,
): { ok: true; iso: string | null } | { ok: false; message: string } {
  const filled = [parts.jy, parts.jm, parts.jd].filter((part) => part !== '').length
  if (filled === 0) return { ok: true, iso: null }
  if (filled < 3) {
    return { ok: false, message: 'تاریخ انقضا را کامل انتخاب کنید یا هر سه بخش را خالی بگذارید.' }
  }
  const jy = Number(parts.jy)
  const jm = Number(parts.jm)
  const jd = Number(parts.jd)
  const iso = jalaliDateToIso(jy, jm, jd)
  if (!iso) {
    return { ok: false, message: 'تاریخ انقضای انتخاب‌شده معتبر نیست.' }
  }
  if (isJalaliDateBeforeToday(jy, jm, jd)) {
    return { ok: false, message: 'تاریخ انقضا نمی‌تواند پیش از امروز باشد.' }
  }
  return { ok: true, iso }
}

function isoToJalaliParts(isoDate: string | null): JalaliParts {
  if (!isoDate) return emptyJalali
  const [gy, gm, gd] = isoDate.split('-').map(Number)
  if (![gy, gm, gd].every(Number.isFinite)) return emptyJalali
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd)
  return { jy: String(jy), jm: String(jm), jd: String(jd) }
}

// ---------------------------------------------------------------------------
// Browse active listings (all staff; inquiries owner / manager)
// ---------------------------------------------------------------------------

function BrowseTab({
  canManage,
  onGoToMine,
}: {
  canManage: boolean
  onGoToMine: () => void
}) {
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [listings, setListings] = useState<MarketplaceListing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [inquiryListingId, setInquiryListingId] = useState<string | null>(null)
  const [inquiryQuantity, setInquiryQuantity] = useState('')
  const [inquiryMessage, setInquiryMessage] = useState('')
  const [inquiryError, setInquiryError] = useState<string | null>(null)
  const [inquirySaving, setInquirySaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listMarketplaceListings({ search: appliedSearch }, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setListings(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت آگهی‌های بازارگاه انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [appliedSearch, reloadKey])

  function openInquiry(listing: MarketplaceListing) {
    setInquiryListingId(listing.id)
    setInquiryQuantity('1')
    setInquiryMessage('')
    setInquiryError(null)
    setNotice(null)
  }

  function closeInquiry() {
    setInquiryListingId(null)
    setInquiryError(null)
  }

  async function submitInquiry(event: FormEvent<HTMLFormElement>, listing: MarketplaceListing) {
    event.preventDefault()
    setInquiryError(null)
    const quantityResult = parseNonNegativeInteger(inquiryQuantity, listing.quantity)
    if (!quantityResult.valid || quantityResult.value === null || quantityResult.value < 1) {
      setInquiryError(
        `تعداد درخواستی باید بین ۱ تا ${formatNumber(listing.quantity)} ${listing.unit} باشد.`,
      )
      return
    }
    const message = inquiryMessage.trim()
    if (message.length < 5 || message.length > 500) {
      setInquiryError('پیام درخواست را بین ۵ تا ۵۰۰ نویسه وارد کنید.')
      return
    }
    setInquirySaving(true)
    try {
      await createInquiry(listing.id, { quantity: quantityResult.value, message })
      setNotice(
        `درخواست خرید برای «${listing.title}» ثبت شد. فروشنده می‌تواند آن را بپذیرد یا رد کند؛ نتیجه در بخش «درخواست‌های خرید» نمایش داده می‌شود.`,
      )
      closeInquiry()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setInquiryError(errorText(err, 'ارسال درخواست خرید انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setInquirySaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <PriceDisclaimer />

      {!canManage && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs leading-6 text-sky-800">
          <Info size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>
            شما امکان مشاهده آگهی‌های فعال بازارگاه را دارید؛ ثبت آگهی و ارسال درخواست خرید فقط
            توسط مالک یا مدیر داروخانه انجام می‌شود.
          </span>
        </div>
      )}

      <FormNotice message={notice} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            setLoading(true)
            setError(null)
            setAppliedSearch(search.trim())
            setReloadKey((key) => key + 1)
          }}
        >
          <div className="min-w-0 flex-1">
            <FieldLabel htmlFor="marketplace-search">جستجو در آگهی‌های فعال</FieldLabel>
            <div className="flex gap-2">
              <input
                id="marketplace-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="نام محصول، ماده مؤثره، دسته یا نام داروخانه"
                className={inputClass(false)}
              />
              <button type="submit" className={secondaryButtonClass} aria-label="جستجوی آگهی">
                <Search size={15} aria-hidden="true" />
                جستجو
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                setError(null)
                setReloadKey((key) => key + 1)
              }}
              className={secondaryButtonClass}
              aria-label="به‌روزرسانی آگهی‌های بازارگاه"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              به‌روزرسانی
            </button>
            {canManage && (
              <button type="button" onClick={onGoToMine} className={primaryButtonClass}>
                <Plus size={15} aria-hidden="true" />
                مدیریت آگهی‌های من
              </button>
            )}
          </div>
        </form>
      </section>

      {loading ? (
        <LoadingBlock
          label="در حال دریافت آگهی‌های بازارگاه..."
          hint="آگهی‌های فعال همه داروخانه‌ها از داده‌های واقعی سامانه خوانده می‌شوند."
        />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : listings.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={Store}
            title="آگهی فعالی پیدا نشد"
            description={
              appliedSearch
                ? 'برای این عبارت جستجو آگهی فعالی وجود ندارد. عبارت دیگری را امتحان کنید.'
                : canManage
                  ? 'هنوز هیچ داروخانه‌ای آگهی فعالی منتشر نکرده است. می‌توانید از بخش «آگهی‌های من» اولین آگهی مازاد خود را ثبت کنید.'
                  : 'هنوز هیچ داروخانه‌ای آگهی فعالی منتشر نکرده است.'
            }
          />
        </div>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2" aria-label="آگهی‌های فعال بازارگاه">
          {listings.map((listing) => {
            const isInquiring = inquiryListingId === listing.id
            return (
              <article
                key={listing.id}
                className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-slate-900">{listing.title}</h3>
                    {listing.generic_name && (
                      <p className="mt-0.5 text-[11px] text-slate-400" dir="ltr">
                        {listing.generic_name}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {listing.is_own && (
                      <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
                        آگهی داروخانه شما
                      </span>
                    )}
                    {listing.category && (
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                        {listing.category}
                      </span>
                    )}
                  </div>
                </div>

                <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-slate-600">
                  <Store size={14} className="text-emerald-700" aria-hidden="true" />
                  فروشنده: {listing.seller_pharmacy_name}
                </p>

                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-2xl bg-emerald-50/70 p-3.5 ring-1 ring-inset ring-emerald-600/10">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                      <Wallet size={13} aria-hidden="true" />
                      قیمت هر {listing.unit}
                    </p>
                    <p className="mt-1.5 text-lg font-extrabold text-emerald-900">
                      {formatIrrAsToman(listing.unit_price_irr)} تومان
                    </p>
                    <p className="mt-1 inline-flex rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      قیمت اعلامی فروشنده · تأییدنشده
                    </p>
                    <p className="mt-1.5 flex items-center gap-1 text-[10px] leading-4 text-emerald-800/70">
                      <Clock3 size={11} aria-hidden="true" />
                      زمان ثبت قیمت: {formatJalaliDateTime(listing.price_recorded_at)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Package size={13} className="text-emerald-700" aria-hidden="true" />
                      مقدار اعلامی مازاد
                    </p>
                    <p className="mt-1.5 text-sm font-extrabold text-slate-900">
                      {formatNumber(listing.quantity)} {listing.unit}
                    </p>
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] leading-5 text-slate-500">
                      <CalendarClock size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
                      {listing.expiry_date
                        ? `انقضا: ${formatExpiryJalali(listing.expiry_date)}`
                        : 'بدون تاریخ انقضای اعلام‌شده'}
                    </p>
                  </div>
                </div>

                {listing.description && (
                  <p className="mt-4 text-xs leading-6 text-slate-600">{listing.description}</p>
                )}

                <div className="mt-4 flex-1" />

                {canManage && !listing.is_own && !isInquiring && (
                  <button
                    type="button"
                    onClick={() => openInquiry(listing)}
                    className={`${primaryButtonClass} w-full sm:w-auto sm:self-start`}
                  >
                    <Send size={14} aria-hidden="true" />
                    ثبت درخواست خرید
                  </button>
                )}

                {listing.is_own && (
                  <p className="text-[11px] leading-5 text-slate-400">
                    این آگهی متعلق به داروخانه شماست؛ برای ویرایش یا بستن از بخش «آگهی‌های من»
                    استفاده کنید.
                  </p>
                )}

                {canManage && !listing.is_own && isInquiring && (
                  <form
                    className="mt-4 space-y-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70"
                    onSubmit={(event) => submitInquiry(event, listing)}
                    noValidate
                  >
                    <FormAlert message={inquiryError ?? undefined} />
                    <div>
                      <FieldLabel htmlFor={`inquiry-quantity-${listing.id}`}>
                        تعداد درخواستی ({listing.unit}) *
                      </FieldLabel>
                      <input
                        id={`inquiry-quantity-${listing.id}`}
                        value={inquiryQuantity}
                        onChange={(event) => setInquiryQuantity(event.target.value)}
                        maxLength={12}
                        inputMode="numeric"
                        className={inputClass(false)}
                        required
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        حداکثر {formatNumber(listing.quantity)} {listing.unit} در این آگهی اعلام شده است.
                      </p>
                    </div>
                    <div>
                      <FieldLabel htmlFor={`inquiry-message-${listing.id}`}>پیام به فروشنده *</FieldLabel>
                      <textarea
                        id={`inquiry-message-${listing.id}`}
                        value={inquiryMessage}
                        onChange={(event) => setInquiryMessage(event.target.value)}
                        maxLength={500}
                        rows={2}
                        placeholder="مثلاً برای خرید عمده نیاز داریم؛ لطفاً شرایط و زمان تحویل را اعلام کنید."
                        className={textareaClass}
                        required
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={inquirySaving} className={primaryButtonClass}>
                        {inquirySaving ? (
                          <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Send size={14} aria-hidden="true" />
                        )}
                        ارسال درخواست
                      </button>
                      <button
                        type="button"
                        onClick={closeInquiry}
                        disabled={inquirySaving}
                        className={secondaryButtonClass}
                      >
                        انصراف
                      </button>
                    </div>
                  </form>
                )}
              </article>
            )
          })}
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// My listings (owner / manager)
// ---------------------------------------------------------------------------

type ListingFormState = {
  title: string
  generic_name: string
  category: string
  description: string
  quantity: string
  unit: string
  price_toman: string
  expiry: JalaliParts
}

const emptyListingForm: ListingFormState = {
  title: '',
  generic_name: '',
  category: '',
  description: '',
  quantity: '',
  unit: 'عدد',
  price_toman: '',
  expiry: emptyJalali,
}

function MineTab() {
  const [status, setStatus] = useState<ListingStatusFilter>('all')
  const [reloadKey, setReloadKey] = useState(0)
  const [listings, setListings] = useState<MarketplaceListing[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingOriginal, setEditingOriginal] = useState<MarketplaceListing | null>(null)
  const [form, setForm] = useState<ListingFormState>(emptyListingForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listMyListings({ status }, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setListings(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت آگهی‌های شما انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [status, reloadKey])

  function updateField<K extends keyof ListingFormState>(field: K, value: ListingFormState[K]) {
    setForm((previous) => ({ ...previous, [field]: value }))
  }

  function openCreate() {
    setEditingId(null)
    setEditingOriginal(null)
    setForm(emptyListingForm)
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function openEdit(listing: MarketplaceListing) {
    setEditingId(listing.id)
    setEditingOriginal(listing)
    setForm({
      title: listing.title,
      generic_name: listing.generic_name ?? '',
      category: listing.category ?? '',
      description: listing.description ?? '',
      quantity: toPersianDigits(listing.quantity),
      unit: listing.unit,
      price_toman: formatIrrAsToman(listing.unit_price_irr),
      expiry: isoToJalaliParts(listing.expiry_date),
    })
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setEditingOriginal(null)
    setFormError(null)
    setForm(emptyListingForm)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    const title = form.title.trim()
    if (title.length < 2) {
      setFormError('عنوان آگهی باید حداقل ۲ نویسه باشد.')
      return
    }
    const unit = form.unit.trim()
    if (unit.length < 1 || unit.length > 30) {
      setFormError('واحد شمارش را وارد کنید (مثلاً عدد، جعبه یا بطری).')
      return
    }
    const quantityResult = parseNonNegativeInteger(form.quantity, 1_000_000)
    if (!quantityResult.valid || quantityResult.value === null || quantityResult.value < 1) {
      setFormError('مقدار آگهی باید بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.')
      return
    }
    const priceResult = parseTomanToIrr(form.price_toman)
    if (!priceResult.valid) {
      setFormError('قیمت واحد را به تومان و به‌صورت عدد صحیح غیرمنفی وارد کنید.')
      return
    }
    if (priceResult.value === null) {
      setFormError('قیمت واحد را به تومان وارد کنید (مثلاً ۱۲۵٬۰۰۰).')
      return
    }
    const expiryResult = expiryPartsToIso(form.expiry)
    if (!expiryResult.ok) {
      setFormError(expiryResult.message)
      return
    }

    const payload: ListingCreatePayload = {
      title,
      generic_name: trimOrNull(form.generic_name),
      category: trimOrNull(form.category),
      description: trimOrNull(form.description),
      quantity: quantityResult.value,
      unit,
      unit_price_irr: priceResult.value,
      expiry_date: expiryResult.iso,
    }

    setSaving(true)
    try {
      if (editingId && editingOriginal) {
        // Send only fields that actually changed so editing the title alone
        // does not refresh the seller-reported price timestamp.
        const changes: ListingUpdatePayload = {}
        if (title !== editingOriginal.title) changes.title = title
        if ((payload.generic_name ?? null) !== (editingOriginal.generic_name ?? null)) {
          changes.generic_name = payload.generic_name ?? null
        }
        if ((payload.category ?? null) !== (editingOriginal.category ?? null)) {
          changes.category = payload.category ?? null
        }
        if ((payload.description ?? null) !== (editingOriginal.description ?? null)) {
          changes.description = payload.description ?? null
        }
        if (quantityResult.value !== editingOriginal.quantity) {
          changes.quantity = quantityResult.value
        }
        if (unit !== editingOriginal.unit) changes.unit = unit
        const priceChanged = priceResult.value !== editingOriginal.unit_price_irr
        if (priceChanged) changes.unit_price_irr = priceResult.value
        if ((expiryResult.iso ?? null) !== (editingOriginal.expiry_date ?? null)) {
          changes.expiry_date = expiryResult.iso
        }
        if (Object.keys(changes).length === 0) {
          setFormError('هیچ تغییری برای ذخیره وجود ندارد.')
          return
        }
        await updateMarketplaceListing(editingId, changes)
        setNotice(
          priceChanged
            ? 'آگهی و قیمت اعلامی آن به‌روزرسانی شد.'
            : 'آگهی به‌روزرسانی شد؛ چون قیمت تغییری نکرده، زمان ثبت قیمت همان زمان قبلی است.',
        )
      } else {
        await createMarketplaceListing(payload)
        setNotice('آگهی مازاد شما با قیمت اعلامی ثبت و برای سایر داروخانه‌ها فعال شد.')
      }
      closeForm()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setFormError(errorText(err, 'ذخیره آگهی انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(listing: MarketplaceListing, next: ListingStatus) {
    setRowError(null)
    setNotice(null)
    setRowBusyId(listing.id)
    try {
      await updateMarketplaceListing(listing.id, { status: next })
      setNotice(
        next === 'closed'
          ? `آگهی «${listing.title}» بسته شد و دیگر در فهرست فعال بازارگاه نمایش داده نمی‌شود.`
          : `آگهی «${listing.title}» دوباره فعال شد.`,
      )
      if (editingId === listing.id) closeForm()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setRowError(errorText(err, 'تغییر وضعیت آگهی انجام نشد.'))
    } finally {
      setRowBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <PriceDisclaimer />
      <FormNotice message={notice} />
      <FormAlert message={rowError ?? undefined} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="sm:w-48">
            <FieldLabel htmlFor="my-listing-status">وضعیت آگهی‌ها</FieldLabel>
            <select
              id="my-listing-status"
              value={status}
              onChange={(event) => {
                const nextStatus = event.target.value as ListingStatusFilter
                if (nextStatus === status) return
                setLoading(true)
                setError(null)
                setStatus(nextStatus)
              }}
              className={selectClass}
            >
              <option value="all">همه</option>
              <option value="active">فعال</option>
              <option value="closed">بسته‌شده</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                setError(null)
                setReloadKey((key) => key + 1)
              }}
              className={secondaryButtonClass}
              aria-label="به‌روزرسانی آگهی‌های من"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              به‌روزرسانی
            </button>
            <button type="button" onClick={openCreate} className={primaryButtonClass}>
              <Plus size={15} aria-hidden="true" />
              ثبت آگهی جدید
            </button>
          </div>
        </div>
      </section>

      {formOpen && (
        <section className="rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingId ? 'ویرایش آگهی مازاد' : 'ثبت آگهی مازاد جدید'}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                اطلاعات این آگهی برای همه داروخانه‌های عضو بازارگاه نمایش داده می‌شود؛ فقط نام
                داروخانه شما به‌عنوان فروشنده دیده می‌شود و اطلاعات انبار شما به اشتراک گذاشته نمی‌شود.
                قیمت اعلامی شما با برچسب «اعلامی فروشنده · تأییدنشده» نمایش داده می‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              بستن
            </button>
          </div>

          <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
            <FormAlert message={formError ?? undefined} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-title">عنوان آگهی *</FieldLabel>
                <input
                  id="listing-title"
                  value={form.title}
                  onChange={(event) => updateField('title', event.target.value)}
                  maxLength={200}
                  placeholder="مثلاً استامینوفن ۵۰۰ (مازاد سالم)"
                  className={inputClass(false)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-generic">نام ژنریک / ماده مؤثره</FieldLabel>
                <input
                  id="listing-generic"
                  value={form.generic_name}
                  onChange={(event) => updateField('generic_name', event.target.value)}
                  maxLength={200}
                  placeholder="مثلاً Paracetamol"
                  className={`${inputClass(false)} text-left`}
                  dir="ltr"
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-category">دسته‌بندی</FieldLabel>
                <input
                  id="listing-category"
                  value={form.category}
                  onChange={(event) => updateField('category', event.target.value)}
                  maxLength={100}
                  placeholder="مثلاً قرص"
                  className={inputClass(false)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-quantity">مقدار اعلامی مازاد *</FieldLabel>
                <input
                  id="listing-quantity"
                  value={form.quantity}
                  onChange={(event) => updateField('quantity', event.target.value)}
                  maxLength={12}
                  inputMode="numeric"
                  placeholder="مثلاً ۲۰"
                  className={inputClass(false)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-unit">واحد شمارش *</FieldLabel>
                <input
                  id="listing-unit"
                  value={form.unit}
                  onChange={(event) => updateField('unit', event.target.value)}
                  maxLength={30}
                  placeholder="عدد، جعبه، بطری..."
                  className={inputClass(false)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-price">قیمت هر واحد (تومان) *</FieldLabel>
                <input
                  id="listing-price"
                  value={form.price_toman}
                  onChange={(event) => updateField('price_toman', event.target.value)}
                  maxLength={24}
                  inputMode="numeric"
                  placeholder="مثلاً ۱۲۵٬۰۰۰"
                  className={inputClass(false)}
                  required
                />
                <p className="mt-1 text-[11px] leading-5 text-slate-500">
                  این مبلغ به‌عنوان «قیمت اعلامی فروشنده» ثبت می‌شود و قیمت تأییدشده بازار نیست.
                </p>
              </div>
              <div>
                <span className="mb-1.5 block text-xs font-bold text-slate-700">
                  تاریخ انقضا (اختیاری، شمسی)
                </span>
                <ExpiryPicker
                  idPrefix="listing-expiry"
                  value={form.expiry}
                  onChange={(next) => updateField('expiry', next)}
                />
                <p className="mt-1 text-[11px] leading-5 text-slate-500">
                  اگر خالی بماند، آگهی «بدون تاریخ انقضای اعلام‌شده» نمایش داده می‌شود.
                </p>
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-description">توضیحات</FieldLabel>
                <textarea
                  id="listing-description"
                  value={form.description}
                  onChange={(event) => updateField('description', event.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="مثلاً بسته‌بندی سالم، نگهداری در انبار خنک، شرایط تحویل"
                  className={textareaClass}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className={primaryButtonClass}>
                {saving ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Plus size={15} aria-hidden="true" />
                )}
                {editingId ? 'ذخیره تغییرات آگهی' : 'ثبت آگهی'}
              </button>
              <button type="button" onClick={closeForm} className={secondaryButtonClass}>
                انصراف
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <LoadingBlock label="در حال دریافت آگهی‌های شما..." />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : listings.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={Store}
            title="هنوز آگهی‌ای ثبت نکرده‌اید"
            description={
              status === 'all'
                ? 'اگر دارویی مازاد و سالم دارید، با دکمه «ثبت آگهی جدید» آن را برای سایر داروخانه‌ها معرفی کنید.'
                : 'برای این فیلتر وضعیت آگهی‌ای وجود ندارد. فیلتر را تغییر دهید یا آگهی جدیدی ثبت کنید.'
            }
          />
        </div>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2" aria-label="آگهی‌های من">
          {listings.map((listing) => (
            <article
              key={listing.id}
              className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900">{listing.title}</h3>
                  {listing.generic_name && (
                    <p className="mt-0.5 text-[11px] text-slate-400" dir="ltr">
                      {listing.generic_name}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={
                      listing.status === 'active'
                        ? 'inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10'
                        : 'inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600'
                    }
                  >
                    {listingStatusLabels[listing.status]}
                  </span>
                  {listing.category && (
                    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                      {listing.category}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-emerald-50/70 p-3.5 ring-1 ring-inset ring-emerald-600/10">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                    <Wallet size={13} aria-hidden="true" />
                    قیمت اعلامی هر {listing.unit}
                  </p>
                  <p className="mt-1.5 text-lg font-extrabold text-emerald-900">
                    {formatIrrAsToman(listing.unit_price_irr)} تومان
                  </p>
                  <p className="mt-1 inline-flex rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    اعلامی فروشنده · تأییدنشده
                  </p>
                  <p className="mt-1.5 flex items-center gap-1 text-[10px] leading-4 text-emerald-800/70">
                    <Clock3 size={11} aria-hidden="true" />
                    زمان ثبت قیمت: {formatJalaliDateTime(listing.price_recorded_at)}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                    <Package size={13} className="text-emerald-700" aria-hidden="true" />
                    مقدار اعلامی مازاد
                  </p>
                  <p className="mt-1.5 text-sm font-extrabold text-slate-900">
                    {formatNumber(listing.quantity)} {listing.unit}
                  </p>
                  <p className="mt-1.5 flex items-center gap-1 text-[11px] leading-5 text-slate-500">
                    <CalendarClock size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
                    {listing.expiry_date
                      ? `انقضا: ${formatExpiryJalali(listing.expiry_date)}`
                      : 'بدون تاریخ انقضای اعلام‌شده'}
                  </p>
                </div>
              </div>

              {listing.description && (
                <p className="mt-4 text-xs leading-6 text-slate-600">{listing.description}</p>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(listing)}
                  className={secondaryButtonClass}
                  aria-label={`ویرایش آگهی ${listing.title}`}
                >
                  <Pencil size={13} aria-hidden="true" />
                  ویرایش
                </button>
                {listing.status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => changeStatus(listing, 'closed')}
                    disabled={rowBusyId === listing.id}
                    className={secondaryButtonClass}
                    aria-label={`بستن آگهی ${listing.title}`}
                  >
                    {rowBusyId === listing.id ? (
                      <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Store size={13} aria-hidden="true" />
                    )}
                    بستن آگهی
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => changeStatus(listing, 'active')}
                    disabled={rowBusyId === listing.id}
                    className={secondaryButtonClass}
                    aria-label={`بازگشایی آگهی ${listing.title}`}
                  >
                    {rowBusyId === listing.id ? (
                      <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={13} aria-hidden="true" />
                    )}
                    بازگشایی آگهی
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Purchase inquiries (owner / manager)
// ---------------------------------------------------------------------------

const scopeLabels: Record<InquiryScope, string> = {
  received: 'درخواست‌های دریافتی',
  sent: 'درخواست‌های ارسالی',
}

function InquiriesTab() {
  const [scope, setScope] = useState<InquiryScope>('received')
  const [reloadKey, setReloadKey] = useState(0)
  const [inquiries, setInquiries] = useState<MarketplaceInquiry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    listInquiries(scope, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setInquiries(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت درخواست‌های خرید انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [scope, reloadKey])

  async function changeInquiryStatus(inquiry: MarketplaceInquiry, status: InquiryTargetStatus) {
    setRowError(null)
    setNotice(null)
    setBusyId(inquiry.id)
    try {
      await updateInquiry(inquiry.id, { status })
      const messages: Record<InquiryTargetStatus, string> = {
        accepted: `درخواست «${inquiry.listing_title}» پذیرفته شد؛ هماهنگی بعدی برای تحویل و پرداخت بر عهده دو داروخانه است.`,
        declined: `درخواست «${inquiry.listing_title}» رد شد.`,
        withdrawn: `درخواست شما برای «${inquiry.listing_title}» پس گرفته شد.`,
      }
      setNotice(messages[status])
      setReloadKey((key) => key + 1)
    } catch (err) {
      setRowError(errorText(err, 'تغییر وضعیت درخواست انجام نشد.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs leading-6 text-sky-800">
        <Info size={16} className="mt-1 shrink-0" aria-hidden="true" />
        <span>
          درخواست خرید فقط یک پیام تماس بین دو داروخانه است. پذیرش یا رد درخواست هیچ رزرو،
          پرداخت، ارسال یا تغییر خودکاری در موجودی و امتیاز ایجاد نمی‌کند. درخواست‌های ارسالی
          فقط برای داروخانه شما و درخواست‌های دریافتی فقط برای آگهی‌های داروخانه شما نمایش
          داده می‌شوند.
        </span>
      </div>

      <FormNotice message={notice} />
      <FormAlert message={rowError ?? undefined} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-2xl bg-slate-100 p-1" role="group" aria-label="نوع درخواست‌ها">
            {(['received', 'sent'] as InquiryScope[]).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={scope === option}
                onClick={() => {
                  if (option === scope) return
                  setLoading(true)
                  setError(null)
                  setRowError(null)
                  setNotice(null)
                  setScope(option)
                }}
                className={[
                  'rounded-xl px-3.5 py-2 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
                  scope === option
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700',
                ].join(' ')}
              >
                {scopeLabels[option]}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError(null)
              setReloadKey((key) => key + 1)
            }}
            className={secondaryButtonClass}
            aria-label="به‌روزرسانی درخواست‌های خرید"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            به‌روزرسانی
          </button>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-slate-500">
          {scope === 'received'
            ? 'درخواست‌هایی که سایر داروخانه‌ها برای آگهی‌های فعال یا بسته‌شده شما فرستاده‌اند.'
            : 'درخواست‌هایی که داروخانه شما برای آگهی‌های سایر داروخانه‌ها فرستاده است.'}
        </p>
      </section>

      {loading ? (
        <LoadingBlock label="در حال دریافت درخواست‌های خرید..." />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : inquiries.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={Handshake}
            title={
              scope === 'received'
                ? 'درخواست دریافتی وجود ندارد'
                : 'هنوز درخواست خریدی ارسال نکرده‌اید'
            }
            description={
              scope === 'received'
                ? 'وقتی داروخانه دیگری برای آگهی‌های شما درخواست خرید بفرستد، در این بخش نمایش داده می‌شود.'
                : 'از بخش «آگهی‌های فعال بازارگاه» می‌توانید برای آگهی داروخانه‌های دیگر درخواست خرید ثبت کنید.'
            }
          />
        </div>
      ) : (
        <section className="space-y-4" aria-label="فهرست درخواست‌های خرید">
          {inquiries.map((inquiry) => (
            <article
              key={inquiry.id}
              className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900">
                    {inquiry.listing_title}
                  </h3>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">
                    {inquiry.direction === 'received'
                      ? `درخواست دریافتی از ${inquiry.buyer_pharmacy_name}`
                      : `درخواست ارسالی به ${inquiry.seller_pharmacy_name}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {inquiry.listing_status === 'closed' && (
                    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                      آگهی بسته‌شده
                    </span>
                  )}
                  <span
                    className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${inquiryStatusTones[inquiry.status]}`}
                  >
                    {inquiryStatusLabels[inquiry.status]}
                  </span>
                </div>
              </div>

              <dl className="mt-4 grid gap-2 rounded-2xl bg-slate-50 p-4 text-[11px] leading-6 ring-1 ring-inset ring-slate-200/70 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-slate-500">فروشنده</dt>
                  <dd className="font-bold text-slate-800">{inquiry.seller_pharmacy_name}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">خریدار</dt>
                  <dd className="font-bold text-slate-800">{inquiry.buyer_pharmacy_name}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">تعداد درخواستی</dt>
                  <dd className="font-bold text-slate-800">
                    {formatNumber(inquiry.quantity)} {inquiry.listing_unit}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">قیمت اعلامی فروشنده (تأییدنشده)</dt>
                  <dd className="font-bold text-slate-800">
                    {formatIrrAsToman(inquiry.listing_unit_price_irr)} تومان برای هر{' '}
                    {inquiry.listing_unit}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 rounded-2xl border border-slate-200/80 bg-white p-3.5">
                <p className="text-[11px] font-bold text-slate-500">پیام درخواست</p>
                <p className="mt-1.5 text-xs leading-6 text-slate-700">{inquiry.message}</p>
              </div>

              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Clock3 size={12} aria-hidden="true" />
                  ثبت: {formatJalaliDateTime(inquiry.created_at)}
                </span>
                <span>ثبت توسط: {inquiry.created_by_name}</span>
              </p>

              {inquiry.status === 'pending' && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {inquiry.direction === 'received' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => changeInquiryStatus(inquiry, 'accepted')}
                        disabled={busyId === inquiry.id}
                        className={primaryButtonClass}
                      >
                        {busyId === inquiry.id ? (
                          <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <ShieldCheck size={14} aria-hidden="true" />
                        )}
                        پذیرش درخواست
                      </button>
                      <button
                        type="button"
                        onClick={() => changeInquiryStatus(inquiry, 'declined')}
                        disabled={busyId === inquiry.id}
                        className={secondaryButtonClass}
                      >
                        رد درخواست
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => changeInquiryStatus(inquiry, 'withdrawn')}
                      disabled={busyId === inquiry.id}
                      className={secondaryButtonClass}
                    >
                      {busyId === inquiry.id ? (
                        <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={14} aria-hidden="true" />
                      )}
                      پس گرفتن درخواست
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page shell
// ---------------------------------------------------------------------------

const tabLabels: Record<TabKey, string> = {
  browse: 'آگهی‌های فعال بازارگاه',
  mine: 'آگهی‌های من',
  inquiries: 'درخواست‌های خرید',
}

export default function MarketplacePage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<TabKey>('browse')

  if (!user) {
    return null
  }

  const canManage = user.role === 'owner' || user.role === 'manager'
  const availableTabs: TabKey[] = canManage ? ['browse', 'mine', 'inquiries'] : ['browse']
  const activeTab = availableTabs.includes(tab) ? tab : 'browse'

  return (
    <WorkspaceShell activePage="marketplace">
      <section
        className="relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-emerald-950/10 sm:p-8"
        style={{
          background: 'linear-gradient(135deg, #134e4a 0%, #0f766e 55%, #047857 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -left-16 -top-24 h-64 w-64 rounded-full bg-teal-300/20 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-50 backdrop-blur-sm">
            <Handshake size={14} aria-hidden="true" />
            بازارگاه عمده‌فروشی داروخانه‌ها · نسخه MVP
          </span>
          <h2 className="mt-4 text-2xl font-extrabold leading-snug tracking-tight sm:text-[1.7rem]">
            بازارگاه مازاد داروخانه‌ها
          </h2>
          <p className="mt-3 text-sm leading-7 text-emerald-50/85">
            داروخانه‌ها می‌توانند مازاد موجودی خود را با قیمت اعلامی و تاریخ انقضا منتشر کنند و
            داروخانه‌های دیگر با ثبت درخواست خرید، مستقیم با فروشنده تماس بگیرند. نام داروخانه
            شما فقط در آگهی‌ها دیده می‌شود و اطلاعات انبار، موجودی داخلی و محصولات شما محرمانه می‌ماند.
          </p>
          <p className="mt-3 flex items-start gap-2 text-xs leading-6 text-emerald-50/80">
            <ShieldCheck size={15} className="mt-1 shrink-0" aria-hidden="true" />
            در این نسخه پرداخت، تضمین مالی، ارسال خودکار و به‌روزرسانی موجودی وجود ندارد؛ همه
            قیمت‌ها اعلامی فروشنده و تأییدنشده هستند و مسئولیت بررسی مجوز و اصالت کالا بر عهده
            دو داروخانه است.
          </p>
        </div>
      </section>

      {canManage && (
        <div
          className="mt-6 flex gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="بخش‌های بازارگاه"
        >
          {availableTabs.map((key) => {
            const selected = activeTab === key
            return (
              <button
                key={key}
                id={`marketplace-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`marketplace-panel-${key}`}
                onClick={() => setTab(key)}
                className={[
                  'shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
                  selected
                    ? 'bg-emerald-700 text-white shadow-lg shadow-emerald-900/15'
                    : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-emerald-50 hover:text-emerald-800',
                ].join(' ')}
              >
                {tabLabels[key]}
              </button>
            )
          })}
        </div>
      )}

      <div
        id={`marketplace-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={canManage ? `marketplace-tab-${activeTab}` : undefined}
        className="mt-4"
      >
        {activeTab === 'browse' && (
          <BrowseTab canManage={canManage} onGoToMine={() => setTab('mine')} />
        )}
        {activeTab === 'mine' && canManage && <MineTab />}
        {activeTab === 'inquiries' && canManage && <InquiriesTab />}
      </div>
    </WorkspaceShell>
  )
}
