import {
  AlertTriangle,
  BellRing,
  Boxes,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  History,
  Info,
  LoaderCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import FormAlert from '../components/FormAlert'
import FormNotice from '../components/FormNotice'
import WorkspaceShell from '../components/WorkspaceShell'
import {
  ApiError,
  downloadBatchesExcel,
  downloadMovementsExcel,
  downloadProductImportTemplate,
  downloadValuationExcel,
  getInventoryAlerts,
  getMovementReport,
  getValuationReport,
  importProducts,
} from '../lib/api'
import type {
  BatchFilter,
  InventoryAlerts,
  InventoryValuationReport,
  MovementReportParams,
  StockMovementReport,
  StockMovementType,
} from '../lib/api'
import {
  formatExpiryJalali,
  formatIrrAsToman,
  formatJalaliDateTime,
  formatNumber,
  formatSignedNumber,
  gregorianToJalali,
  jalaliDateToIso,
  jalaliMonthLength,
  jalaliMonths,
  tehranTodayJalali,
  toPersianDigits,
} from '../lib/format'
import { roleLabels } from '../lib/labels'
import { inputClass } from '../lib/styles'

type TabKey = 'alerts' | 'valuation' | 'movements' | 'excel'
type DateParts = { jy: string; jm: string; jd: string }

type LoadState<T> = {
  loading: boolean
  data: T | null
  error: string | null
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function tehranTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function addDaysIso(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

function isoToJalaliParts(isoDate: string): DateParts {
  const [gy, gm, gd] = isoDate.split('-').map(Number)
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd)
  return { jy: String(jy), jm: String(jm), jd: String(jd) }
}

function defaultMovementRange() {
  const todayIso = tehranTodayIso()
  const fromIso = addDaysIso(todayIso, -29)
  return {
    from: isoToJalaliParts(fromIso),
    to: isoToJalaliParts(todayIso),
    fromIso,
    toIso: todayIso,
  }
}

function dayDifference(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00Z`).getTime()
  const to = new Date(`${toIso}T00:00:00Z`).getTime()
  return Math.round((to - from) / 86_400_000)
}

const movementTypeLabels: Record<StockMovementType, string> = {
  receipt: 'دریافت',
  count: 'شمارش',
  adjustment: 'اصلاح',
}

const movementTypeTones: Record<StockMovementType, string> = {
  receipt: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
  count: 'bg-sky-50 text-sky-700 ring-sky-600/10',
  adjustment: 'bg-amber-50 text-amber-800 ring-amber-600/10',
}

const batchExportStatusOptions: Array<{ value: BatchFilter; label: string }> = [
  { value: 'in_stock', label: 'دارای موجودی' },
  { value: 'expiring_soon', label: 'نزدیک انقضا' },
  { value: 'expired', label: 'منقضی' },
  { value: 'all', label: 'همه بچ‌ها' },
]

const selectClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-50'

function MetricCard({
  title,
  value,
  caption,
  icon: Icon,
  tone = 'emerald',
}: {
  title: string
  value: string
  caption: string
  icon: LucideIcon
  tone?: 'emerald' | 'sky' | 'amber' | 'rose' | 'slate'
}) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-700',
    sky: 'bg-sky-50 text-sky-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    slate: 'bg-slate-100 text-slate-600',
  }

  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-500">{title}</p>
          <p className="mt-2.5 break-words text-xl font-extrabold leading-tight text-slate-900">
            {value}
          </p>
        </div>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
          <Icon size={18} strokeWidth={2} aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{caption}</p>
    </article>
  )
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-white px-4 py-14 text-center ring-1 ring-inset ring-slate-200/80"
    >
      <LoaderCircle size={26} className="animate-spin text-emerald-700" aria-hidden="true" />
      <p className="text-sm font-bold text-slate-700">{label}</p>
      <p className="text-xs leading-5 text-slate-500">اطلاعات از داده‌های واقعی داروخانه شما خوانده می‌شود.</p>
    </div>
  )
}

function ErrorBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-3xl border border-rose-200 bg-rose-50 p-5 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="flex items-start gap-2">
        <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </span>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
      >
        <RefreshCw size={14} aria-hidden="true" />
        تلاش دوباره
      </button>
    </div>
  )
}

function EmptyBlock({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description: string
}) {
  return (
    <div className="rounded-2xl bg-slate-50 px-4 py-10 text-center ring-1 ring-inset ring-slate-200/70">
      <Icon size={26} className="mx-auto text-slate-400" aria-hidden="true" />
      <p className="mt-3 text-sm font-bold text-slate-700">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">{description}</p>
    </div>
  )
}

function JalaliDateFields({
  idPrefix,
  label,
  value,
  years,
  disabled,
  onChange,
}: {
  idPrefix: string
  label: string
  value: DateParts
  years: number[]
  disabled?: boolean
  onChange: (part: 'jy' | 'jm' | 'jd', value: string) => void
}) {
  const monthLength = jalaliMonthLength(Number(value.jy), Number(value.jm))
  const days = Array.from({ length: monthLength }, (_, index) => index + 1)

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 text-xs font-bold text-slate-700">{label}</legend>
      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-day`}
            className="mb-1 block text-[11px] font-bold text-slate-500"
          >
            روز
          </label>
          <select
            id={`${idPrefix}-day`}
            name={`${idPrefix}_day`}
            value={value.jd}
            onChange={(event) => onChange('jd', event.target.value)}
            className={selectClass}
          >
            {days.map((day) => (
              <option key={day} value={String(day)}>
                {toPersianDigits(day)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-month`}
            className="mb-1 block text-[11px] font-bold text-slate-500"
          >
            ماه
          </label>
          <select
            id={`${idPrefix}-month`}
            name={`${idPrefix}_month`}
            value={value.jm}
            onChange={(event) => onChange('jm', event.target.value)}
            className={selectClass}
          >
            {jalaliMonths.map((month, index) => (
              <option key={month} value={String(index + 1)}>
                {month}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-year`}
            className="mb-1 block text-[11px] font-bold text-slate-500"
          >
            سال
          </label>
          <select
            id={`${idPrefix}-year`}
            name={`${idPrefix}_year`}
            value={value.jy}
            onChange={(event) => onChange('jy', event.target.value)}
            className={selectClass}
          >
            {years.map((year) => (
              <option key={year} value={String(year)}>
                {toPersianDigits(year)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </fieldset>
  )
}

function BatchAlertRow({ batch, tone }: { batch: InventoryAlerts['expired'][number]; tone: 'expired' | 'near' }) {
  const daysLabel =
    batch.days_until_expiry < 0
      ? `${formatNumber(Math.abs(batch.days_until_expiry))} روز گذشته`
      : batch.days_until_expiry === 0
        ? 'امروز منقضی می‌شود'
        : `${formatNumber(batch.days_until_expiry)} روز تا انقضا`

  return (
    <li
      className={[
        'flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between',
        tone === 'expired'
          ? 'border-rose-200/70 bg-rose-50/40'
          : 'border-amber-200/70 bg-amber-50/40',
      ].join(' ')}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-extrabold text-slate-900">{batch.product_name}</p>
          {batch.product_is_archived && (
            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              بایگانی‌شده
            </span>
          )}
        </div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">
          {[batch.product_generic_name, `شماره بچ: ${batch.batch_number}`]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
            انقضا: {formatExpiryJalali(batch.expiry_date)}
          </span>
          <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
            موجودی: {formatNumber(batch.quantity_on_hand)} {batch.product_unit}
          </span>
        </div>
      </div>
      <span
        className={[
          'inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs font-extrabold ring-1 ring-inset sm:self-center',
          tone === 'expired'
            ? 'bg-rose-100 text-rose-800 ring-rose-600/10'
            : 'bg-amber-100 text-amber-800 ring-amber-600/10',
        ].join(' ')}
      >
        <CalendarClock size={14} aria-hidden="true" />
        {daysLabel}
      </span>
    </li>
  )
}

function AlertsPanel({
  state,
  onRefresh,
}: {
  state: LoadState<InventoryAlerts>
  onRefresh: () => void
}) {
  const data = state.data

  if (state.error && !data) {
    return <ErrorBlock message={state.error} onRetry={onRefresh} />
  }

  if (!data) {
    return <LoadingBlock label="در حال دریافت هشدارهای موجودی..." />
  }

  return (
    <div className="space-y-5">
      {state.error && <ErrorBlock message={state.error} onRetry={onRefresh} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          title="کمبود موجودی"
          value={formatNumber(data.low_stock.length)}
          caption="محصولات فعال با موجودی قابل فروش کمتر از نقطه سفارش."
          icon={AlertTriangle}
          tone={data.low_stock.length > 0 ? 'amber' : 'emerald'}
        />
        <MetricCard
          title="بچ‌های منقضی"
          value={formatNumber(data.expired.length)}
          caption="بچ‌های دارای موجودی که تاریخ انقضای آن‌ها گذشته است."
          icon={Boxes}
          tone={data.expired.length > 0 ? 'rose' : 'emerald'}
        />
        <MetricCard
          title="نزدیک انقضا"
          value={formatNumber(data.near_expiry.length)}
          caption={`بچ‌های دارای موجودی با انقضای امروز تا ${formatNumber(data.near_expiry_days)} روز آینده.`}
          icon={CalendarClock}
          tone={data.near_expiry.length > 0 ? 'amber' : 'emerald'}
        />
      </div>

      <section
        aria-labelledby="alerts-low-stock-title"
        className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="alerts-low-stock-title" className="text-base font-extrabold text-slate-900">
              کمبود موجودی محصولات
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              موجودی منقضی در محاسبه موجودی قابل فروش لحاظ نمی‌شود. هشدار تاریخ{' '}
              {formatExpiryJalali(data.generated_for_date)}
            </p>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/10">
            {formatNumber(data.low_stock.length)} محصول
          </span>
        </div>

        {data.low_stock.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              icon={CheckCircle2}
              title="کمبود موجودی وجود ندارد"
              description="موجودی قابل فروش همه محصولات فعال حداقل به اندازه نقطه سفارش آن‌هاست."
            />
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.low_stock.map((item) => (
              <li
                key={item.product_id}
                className="flex flex-col gap-3 rounded-2xl border border-amber-200/70 bg-amber-50/50 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-slate-900">{item.product_name}</p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">
                    {[item.product_generic_name, `واحد: ${item.product_unit}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
                      موجودی قابل فروش: {formatNumber(item.sellable_quantity)}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
                      نقطه سفارش: {formatNumber(item.reorder_point)}
                    </span>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-amber-100 px-3 py-1.5 text-xs font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/10 sm:self-center">
                  <AlertTriangle size={14} aria-hidden="true" />
                  کمبود {formatNumber(item.shortage)} {item.product_unit}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section
          aria-labelledby="alerts-expired-title"
          className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="alerts-expired-title" className="text-base font-extrabold text-slate-900">
                بچ‌های منقضی
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                بچ‌هایی که تاریخ انقضای آن‌ها گذشته و هنوز موجودی دارند.
              </p>
            </div>
            <span className="rounded-full bg-rose-50 px-3 py-1.5 text-xs font-extrabold text-rose-700 ring-1 ring-inset ring-rose-600/10">
              {formatNumber(data.expired.length)} بچ
            </span>
          </div>
          {data.expired.length === 0 ? (
            <div className="mt-4">
              <EmptyBlock
                icon={CheckCircle2}
                title="بچ منقضی با موجودی وجود ندارد"
                description="بچ‌هایی که منقضی شده‌اند و موجودی‌شان صفر است در این فهرست نمایش داده نمی‌شوند."
              />
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {data.expired.map((batch) => (
                <BatchAlertRow key={batch.batch_id} batch={batch} tone="expired" />
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="alerts-near-title"
          className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="alerts-near-title" className="text-base font-extrabold text-slate-900">
                بچ‌های نزدیک انقضا
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                بچ‌های دارای موجودی با انقضای امروز تا {formatNumber(data.near_expiry_days)} روز
                آینده.
              </p>
            </div>
            <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/10">
              {formatNumber(data.near_expiry.length)} بچ
            </span>
          </div>
          {data.near_expiry.length === 0 ? (
            <div className="mt-4">
              <EmptyBlock
                icon={CalendarClock}
                title="بچی نزدیک انقضا وجود ندارد"
                description={`هیچ بچ دارای موجودی تا ${formatNumber(data.near_expiry_days)} روز آینده منقضی نمی‌شود.`}
              />
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {data.near_expiry.map((batch) => (
                <BatchAlertRow key={batch.batch_id} batch={batch} tone="near" />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function ValuationPanel({
  state,
  onRetry,
  onOpenExcel,
}: {
  state: LoadState<InventoryValuationReport>
  onRetry: () => void
  onOpenExcel: () => void
}) {
  const report = state.data

  if (state.error && !report) {
    return <ErrorBlock message={state.error} onRetry={onRetry} />
  }

  if (!report) {
    return <LoadingBlock label="در حال محاسبه گزارش ارزش موجودی..." />
  }

  const { totals, rows } = report

  return (
    <div className="space-y-5">
      {state.error && <ErrorBlock message={state.error} onRetry={onRetry} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="ارزش موجودی"
          value={`${formatIrrAsToman(totals.inventory_value_irr)} تومان`}
          caption={
            totals.unpriced_products > 0
              ? `${formatNumber(totals.unpriced_products)} محصول بدون قیمت خرید است؛ ارزش آن‌ها در جمع لحاظ نشده است.`
              : 'بر اساس قیمت خرید محصول و موجودی همه بچ‌های دارای کالا، شامل منقضی‌ها.'
          }
          icon={Wallet}
          tone="sky"
        />
        <MetricCard
          title="محصولات دارای موجودی"
          value={formatNumber(totals.product_count)}
          caption="محصولات فعال و بایگانی‌شده‌ای که حداقل یک بچ با موجودی دارند."
          icon={Package}
          tone="emerald"
        />
        <MetricCard
          title="مجموع موجودی"
          value={formatNumber(totals.total_quantity)}
          caption={`قابل فروش ${formatNumber(totals.sellable_quantity)} · منقضی ${formatNumber(totals.expired_quantity)} · نزدیک انقضا ${formatNumber(totals.near_expiry_quantity)}`}
          icon={Boxes}
          tone="slate"
        />
        <MetricCard
          title="محصولات بدون قیمت خرید"
          value={formatNumber(totals.unpriced_products)}
          caption="برای قیمت‌گذاری آن‌ها از بخش محصولات، قیمت خرید را ثبت کنید."
          icon={Info}
          tone={totals.unpriced_products > 0 ? 'amber' : 'emerald'}
        />
      </div>

      <section
        aria-labelledby="valuation-report-title"
        className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="valuation-report-title" className="text-base font-extrabold text-slate-900">
              گزارش ارزش موجودی
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              تاریخ گزارش: {formatExpiryJalali(report.generated_for_date)} · موجودی‌ها بر اساس روز
              تهران محاسبه شده‌اند.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            دریافت خروجی اکسل
          </button>
        </div>

        {rows.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              icon={Boxes}
              title="هنوز بچی با موجودی ثبت نشده است"
              description="پس از ثبت دریافت در بخش موجودی و انبار، ارزش موجودی محصولات در این گزارش نمایش داده می‌شود."
            />
            <div className="mt-4 flex justify-center">
              <Link
                to="/inventory"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              >
                رفتن به موجودی و انبار
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/80">
            <table className="w-full min-w-[900px] text-right text-xs">
              <caption className="sr-only">
                ارزش موجودی محصولات بر اساس قیمت خرید و موجودی بچ‌ها به تومان
              </caption>
              <thead className="bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3 font-bold">محصول</th>
                  <th scope="col" className="px-3 py-3 font-bold">واحد</th>
                  <th scope="col" className="px-3 py-3 font-bold">وضعیت</th>
                  <th scope="col" className="px-3 py-3 font-bold">قیمت خرید (تومان)</th>
                  <th scope="col" className="px-3 py-3 font-bold">موجودی کل</th>
                  <th scope="col" className="px-3 py-3 font-bold">قابل فروش</th>
                  <th scope="col" className="px-3 py-3 font-bold">منقضی</th>
                  <th scope="col" className="px-3 py-3 font-bold">نزدیک انقضا</th>
                  <th scope="col" className="px-4 py-3 font-bold">ارزش موجودی (تومان)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.product_id} className="align-top hover:bg-slate-50/60">
                    <th scope="row" className="px-4 py-3 text-right font-normal">
                      <p className="font-extrabold text-slate-900">{row.product_name}</p>
                      {row.product_generic_name && (
                        <p className="mt-0.5 text-[11px] text-slate-500">{row.product_generic_name}</p>
                      )}
                    </th>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{row.product_unit}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span
                        className={[
                          'inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold',
                          row.product_is_archived
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-emerald-50 text-emerald-700',
                        ].join(' ')}
                      >
                        {row.product_is_archived ? 'بایگانی‌شده' : 'فعال'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                      {row.purchase_price_irr === null
                        ? 'ثبت نشده'
                        : formatIrrAsToman(row.purchase_price_irr)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-800">
                      {formatNumber(row.total_quantity)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-emerald-700">
                      {formatNumber(row.sellable_quantity)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-rose-700">
                      {formatNumber(row.expired_quantity)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-amber-700">
                      {formatNumber(row.near_expiry_quantity)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-extrabold text-slate-900">
                      {row.inventory_value_irr === null
                        ? 'ثبت نشده'
                        : `${formatIrrAsToman(row.inventory_value_irr)} تومان`}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50/80 text-slate-800">
                <tr>
                  <th scope="row" colSpan={4} className="px-4 py-3 text-right font-extrabold">
                    جمع کل ({formatNumber(totals.product_count)} محصول)
                  </th>
                  <td className="whitespace-nowrap px-3 py-3 font-extrabold">
                    {formatNumber(totals.total_quantity)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-extrabold text-emerald-700">
                    {formatNumber(totals.sellable_quantity)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-extrabold text-rose-700">
                    {formatNumber(totals.expired_quantity)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-extrabold text-amber-700">
                    {formatNumber(totals.near_expiry_quantity)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-extrabold">
                    {formatIrrAsToman(totals.inventory_value_irr)} تومان
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-5 text-slate-500">
          «قابل فروش» شامل موجودی بچ‌هایی است که منقضی نشده‌اند. «نزدیک انقضا» زیرمجموعه قابل
          فروش و شامل موجودی بچ‌های دارای انقضای امروز تا {formatNumber(report.near_expiry_days)}{' '}
          روز آینده است.
        </p>
      </section>
    </div>
  )
}

function MovementsPanel({
  state,
  draft,
  years,
  formError,
  downloading,
  downloadError,
  downloadNotice,
  onDownload,
  onChangeDraft,
  onApplyRange,
  onResetRange,
  onRetry,
}: {
  state: LoadState<StockMovementReport>
  draft: { from: DateParts; to: DateParts }
  years: number[]
  formError: string | null
  downloading: boolean
  downloadError: string | null
  downloadNotice: string | null
  onDownload: () => void
  onChangeDraft: (which: 'from' | 'to', part: 'jy' | 'jm' | 'jd', value: string) => void
  onApplyRange: (event: FormEvent<HTMLFormElement>) => void
  onResetRange: () => void
  onRetry: () => void
}) {
  const report = state.data

  return (
    <div className="space-y-5">
      <section
        aria-labelledby="movement-range-title"
        className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <History size={20} aria-hidden="true" />
          </span>
          <div>
            <h3 id="movement-range-title" className="text-base font-extrabold text-slate-900">
              گزارش حرکات انبار
            </h3>
            <p className="mt-1 text-xs leading-6 text-slate-500">
              بازه تاریخ را به تقویم شمسی انتخاب کنید؛ روزهای گزارش بر اساس روز تهران محاسبه
              می‌شوند. اگر تاریخی انتخاب نشود، ۳۰ روز اخیر نمایش داده می‌شود و بیشترین بازه
              مجاز ۳۶۶ روز است.
            </p>
          </div>
        </div>

        <form onSubmit={onApplyRange} className="mt-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <JalaliDateFields
              idPrefix="movement-from"
              label="از تاریخ"
              value={draft.from}
              years={years}
              disabled={state.loading}
              onChange={(part, value) => onChangeDraft('from', part, value)}
            />
            <JalaliDateFields
              idPrefix="movement-to"
              label="تا تاریخ"
              value={draft.to}
              years={years}
              disabled={state.loading}
              onChange={(part, value) => onChangeDraft('to', part, value)}
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-6 text-rose-800"
            >
              <AlertTriangle size={15} className="mt-1 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              id="movement-apply-range"
              disabled={state.loading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {state.loading ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              نمایش گزارش
            </button>
            <button
              type="button"
              id="movement-reset-range"
              onClick={onResetRange}
              disabled={state.loading}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              ۳۰ روز اخیر
            </button>
            <button
              type="button"
              id="movement-download-excel"
              onClick={onDownload}
              disabled={downloading || state.loading || !report}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-xs font-bold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {downloading ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              {downloading ? 'در حال تهیه فایل...' : 'دریافت اکسل این بازه'}
            </button>
          </div>
        </form>

        <div className="mt-4">
          <FormNotice message={downloadNotice} />
          <FormAlert message={downloadError ?? undefined} />
        </div>
      </section>

      {state.error && !report ? (
        <ErrorBlock message={state.error} onRetry={onRetry} />
      ) : !report ? (
        <LoadingBlock label="در حال دریافت گزارش حرکات انبار..." />
      ) : (
        <>
          {state.error && <ErrorBlock message={state.error} onRetry={onRetry} />}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              title="تعداد حرکات"
              value={formatNumber(report.summary.movement_count)}
              caption={`از ${formatExpiryJalali(report.from_date)} تا ${formatExpiryJalali(report.to_date)}`}
              icon={History}
              tone="slate"
            />
            <MetricCard
              title="مجموع دریافت"
              value={formatSignedNumber(report.summary.receipt_quantity)}
              caption="مجموع مقداری که با ثبت دریافت به انبار افزوده شده است."
              icon={Boxes}
              tone="emerald"
            />
            <MetricCard
              title="خالص شمارش"
              value={formatSignedNumber(report.summary.count_net_delta)}
              caption="اختلاف موجودی ثبت‌شده در شمارش‌ها با موجودی پیش از شمارش."
              icon={CheckCircle2}
              tone="sky"
            />
            <MetricCard
              title="خالص اصلاح"
              value={formatSignedNumber(report.summary.adjustment_net_delta)}
              caption="مجموع افزایش‌ها و کسری‌های ثبت‌شده در اصلاح موجودی."
              icon={AlertTriangle}
              tone="amber"
            />
            <MetricCard
              title="خالص تغییر موجودی"
              value={formatSignedNumber(report.summary.net_delta)}
              caption="برآیند دریافت‌ها، شمارش‌ها و اصلاح‌های این بازه."
              icon={Wallet}
              tone="emerald"
            />
          </div>

          <section
            aria-labelledby="movement-report-title"
            className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 id="movement-report-title" className="text-base font-extrabold text-slate-900">
                  فهرست حرکات بازه
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  از {formatExpiryJalali(report.from_date)} تا {formatExpiryJalali(report.to_date)}
                  {' '}· جدیدترین حرکات در ابتدای فهرست
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-700">
                {formatNumber(report.rows.length)} حرکت
              </span>
            </div>

            {report.rows.length === 0 ? (
              <div className="mt-4">
                <EmptyBlock
                  icon={History}
                  title="حرکتی در این بازه ثبت نشده است"
                  description="در بازه انتخاب‌شده دریافت، شمارش یا اصلاح موجودی ثبت نشده است. بازه دیگری را امتحان کنید."
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/80">
                <table className="w-full min-w-[980px] text-right text-xs">
                  <caption className="sr-only">
                    حرکات انبار ثبت‌شده در بازه تاریخ انتخابی همراه با کاربر ثبت‌کننده
                  </caption>
                  <thead className="bg-slate-50 text-[11px] text-slate-500">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-bold">تاریخ و ساعت</th>
                      <th scope="col" className="px-3 py-3 font-bold">نوع حرکت</th>
                      <th scope="col" className="px-3 py-3 font-bold">محصول</th>
                      <th scope="col" className="px-3 py-3 font-bold">شماره بچ</th>
                      <th scope="col" className="px-3 py-3 font-bold">تغییر موجودی</th>
                      <th scope="col" className="px-3 py-3 font-bold">موجودی پس از حرکت</th>
                      <th scope="col" className="px-3 py-3 font-bold">کاربر</th>
                      <th scope="col" className="px-4 py-3 font-bold">توضیح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.map((movement) => (
                      <tr key={movement.id} className="align-top hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {formatJalaliDateTime(movement.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${movementTypeTones[movement.movement_type]}`}
                          >
                            {movementTypeLabels[movement.movement_type]}
                          </span>
                        </td>
                        <th scope="row" className="px-3 py-3 text-right font-bold text-slate-900">
                          {movement.product_name}
                        </th>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                          {movement.batch_number}
                        </td>
                        <td
                          className={[
                            'whitespace-nowrap px-3 py-3 font-extrabold',
                            movement.quantity_delta > 0
                              ? 'text-emerald-700'
                              : movement.quantity_delta < 0
                                ? 'text-rose-700'
                                : 'text-slate-600',
                          ].join(' ')}
                        >
                          {formatSignedNumber(movement.quantity_delta)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-800">
                          {formatNumber(movement.quantity_after)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          <span className="block font-bold">{movement.performed_by_name}</span>
                          <span className="mt-0.5 block text-[10px] text-slate-500">
                            {roleLabels[movement.performed_by_role]}
                          </span>
                        </td>
                        <td className="max-w-56 break-words px-4 py-3 text-slate-600">
                          {movement.note || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="mt-3 text-[11px] leading-5 text-slate-500">
              حرکات انبار فقط افزوده می‌شوند و قابل ویرایش یا حذف نیستند؛ این فهرست فقط شامل
              حرکات همین داروخانه است.
            </p>
          </section>
        </>
      )}
    </div>
  )
}

export default function ReportsPage() {
  const { user } = useAuth()

  const role = user?.role
  const canView = role === 'owner' || role === 'manager' || role === 'employee'
  const canReport = role === 'owner' || role === 'manager'

  const [activeTab, setActiveTab] = useState<TabKey>('alerts')

  const [alertsRound, setAlertsRound] = useState(0)
  const [alertsState, setAlertsState] = useState<LoadState<InventoryAlerts>>({
    loading: true,
    data: null,
    error: null,
  })

  const [valuationRound, setValuationRound] = useState(0)
  const [valuationState, setValuationState] = useState<LoadState<InventoryValuationReport>>({
    loading: true,
    data: null,
    error: null,
  })

  const [movementYears] = useState<number[]>(() => {
    const today = tehranTodayJalali()
    return Array.from({ length: 4 }, (_, index) => today.jy - 2 + index)
  })
  const [movementDraft, setMovementDraft] = useState<{ from: DateParts; to: DateParts }>(() => {
    const range = defaultMovementRange()
    return { from: range.from, to: range.to }
  })
  const [movementQuery, setMovementQuery] = useState<MovementReportParams>(() => {
    const range = defaultMovementRange()
    return { from_date: range.fromIso, to_date: range.toIso }
  })
  const [movementFormError, setMovementFormError] = useState<string | null>(null)
  const [movementRound, setMovementRound] = useState(0)
  const [movementState, setMovementState] = useState<LoadState<StockMovementReport>>({
    loading: true,
    data: null,
    error: null,
  })

  const [downloadBusy, setDownloadBusy] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null)
  const [batchExportSearch, setBatchExportSearch] = useState('')
  const [batchExportStatus, setBatchExportStatus] = useState<BatchFilter>('in_stock')

  const [importFile, setImportFile] = useState<File | null>(null)
  const [importInputKey, setImportInputKey] = useState(0)
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importNotice, setImportNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!canView) {
      return
    }
    const controller = new AbortController()
    getInventoryAlerts(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setAlertsState({ loading: false, data, error: null })
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        setAlertsState((current) => ({
          loading: false,
          data: current.data,
          error: errorText(
            error,
            'دریافت هشدارهای موجودی انجام نشد. لطفاً دوباره تلاش کنید.',
          ),
        }))
      })
    return () => controller.abort()
  }, [alertsRound, canView])

  useEffect(() => {
    if (!canReport) {
      return
    }
    const controller = new AbortController()
    getValuationReport(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setValuationState({ loading: false, data, error: null })
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        setValuationState((current) => ({
          loading: false,
          data: current.data,
          error: errorText(
            error,
            'دریافت گزارش ارزش موجودی انجام نشد. لطفاً دوباره تلاش کنید.',
          ),
        }))
      })
    return () => controller.abort()
  }, [valuationRound, canReport])

  const queryFrom = movementQuery.from_date
  const queryTo = movementQuery.to_date

  useEffect(() => {
    if (!canReport) {
      return
    }
    const controller = new AbortController()
    getMovementReport({ from_date: queryFrom, to_date: queryTo }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setMovementState({ loading: false, data, error: null })
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        setMovementState((current) => ({
          loading: false,
          data: current.data,
          error: errorText(
            error,
            'دریافت گزارش حرکات انبار انجام نشد. لطفاً دوباره تلاش کنید.',
          ),
        }))
      })
    return () => controller.abort()
  }, [movementRound, queryFrom, queryTo, canReport])

  if (!user) {
    return null
  }

  if (!canView) {
    return (
      <WorkspaceShell activePage="reports">
        <section className="mx-auto max-w-lg rounded-3xl border border-slate-200/80 bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-8">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-700">
            <ShieldCheck size={22} aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-extrabold text-slate-900">
            شما به این بخش دسترسی ندارید.
          </h2>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            هشدارها و گزارش‌های موجودی فقط برای مالک، مدیر و کارمند داروخانه در دسترس است. برای
            دریافت دسترسی با مالک داروخانه هماهنگ کنید.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            بازگشت به پیشخوان
          </Link>
        </section>
      </WorkspaceShell>
    )
  }

  const effectiveTab: TabKey = canReport ? activeTab : 'alerts'

  const tabs: Array<{ key: TabKey; label: string; icon: LucideIcon; reportOnly?: boolean }> = [
    { key: 'alerts', label: 'هشدارهای موجودی', icon: BellRing },
    { key: 'valuation', label: 'ارزش موجودی', icon: Wallet, reportOnly: true },
    { key: 'movements', label: 'حرکات انبار', icon: History, reportOnly: true },
    { key: 'excel', label: 'خروجی اکسل و ورود محصولات', icon: FileSpreadsheet, reportOnly: true },
  ]
  const visibleTabs = tabs.filter((tab) => canReport || !tab.reportOnly)

  const anyLoading =
    alertsState.loading ||
    (canReport && (valuationState.loading || movementState.loading))

  function refreshAll() {
    refreshAlerts()
    if (canReport) {
      refreshValuation()
      refreshMovements()
    }
  }

  function refreshAlerts() {
    setAlertsState((current) => ({ ...current, loading: true, error: null }))
    setAlertsRound((round) => round + 1)
  }

  function refreshValuation() {
    setValuationState((current) => ({ ...current, loading: true, error: null }))
    setValuationRound((round) => round + 1)
  }

  function refreshMovements() {
    setMovementState((current) => ({ ...current, loading: true, error: null }))
    setMovementRound((round) => round + 1)
  }

  function updateMovementDraft(which: 'from' | 'to', part: 'jy' | 'jm' | 'jd', value: string) {
    setMovementFormError(null)
    setMovementDraft((current) => {
      const target = current[which]
      const updated: DateParts = { ...target, [part]: value }
      if (part === 'jy' || part === 'jm') {
        const length = jalaliMonthLength(Number(updated.jy), Number(updated.jm))
        if (Number(updated.jd) > length) {
          updated.jd = String(length)
        }
      }
      return { ...current, [which]: updated }
    })
  }

  function handleApplyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMovementFormError(null)
    const fromIso = jalaliDateToIso(
      Number(movementDraft.from.jy),
      Number(movementDraft.from.jm),
      Number(movementDraft.from.jd),
    )
    const toIso = jalaliDateToIso(
      Number(movementDraft.to.jy),
      Number(movementDraft.to.jm),
      Number(movementDraft.to.jd),
    )
    if (!fromIso || !toIso) {
      setMovementFormError('تاریخ شروع یا پایان گزارش معتبر نیست.')
      return
    }
    if (fromIso > toIso) {
      setMovementFormError('تاریخ شروع گزارش نباید بعد از تاریخ پایان آن باشد.')
      return
    }
    if (dayDifference(fromIso, toIso) > 365) {
      setMovementFormError('بازه گزارش حداکثر می‌تواند ۳۶۶ روز باشد.')
      return
    }
    setMovementState((current) => ({ ...current, loading: true, error: null }))
    setMovementQuery({ from_date: fromIso, to_date: toIso })
    setMovementRound((round) => round + 1)
  }

  function handleResetRange() {
    const range = defaultMovementRange()
    setMovementDraft({ from: range.from, to: range.to })
    setMovementFormError(null)
    setMovementState((current) => ({ ...current, loading: true, error: null }))
    setMovementQuery({ from_date: range.fromIso, to_date: range.toIso })
    setMovementRound((round) => round + 1)
  }

  async function runDownload(key: string, action: () => Promise<void>, successMessage: string) {
    setDownloadBusy(key)
    setDownloadError(null)
    setDownloadNotice(null)
    try {
      await action()
      setDownloadNotice(successMessage)
    } catch (error) {
      setDownloadError(
        errorText(error, 'دریافت فایل اکسل انجام نشد. لطفاً دوباره تلاش کنید.'),
      )
    } finally {
      setDownloadBusy(null)
    }
  }

  function handleDownloadValuation() {
    void runDownload(
      'valuation',
      () => downloadValuationExcel(),
      'فایل اکسل ارزش موجودی دریافت شد.',
    )
  }

  function handleDownloadBatches(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void runDownload(
      'batches',
      () =>
        downloadBatchesExcel({
          search: batchExportSearch,
          status: batchExportStatus,
        }),
      'فایل اکسل بچ‌های موجودی دریافت شد.',
    )
  }

  function handleDownloadMovements() {
    void runDownload(
      'movements',
      () => downloadMovementsExcel(movementQuery),
      'فایل اکسل حرکات انبار دریافت شد.',
    )
  }

  function handleDownloadTemplate() {
    void runDownload(
      'template',
      () => downloadProductImportTemplate(),
      'قالب اکسل محصولات دریافت شد.',
    )
  }

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setImportError(null)
    setImportNotice(null)

    if (!importFile) {
      setImportError('لطفاً ابتدا فایل اکسل محصولات را انتخاب کنید.')
      return
    }
    if (!importFile.name.toLowerCase().endsWith('.xlsx')) {
      setImportError('فقط فایل اکسل با پسوند xlsx پذیرفته می‌شود.')
      return
    }
    if (importFile.size === 0) {
      setImportError('فایل اکسل خالی است.')
      return
    }
    if (importFile.size > 2 * 1024 * 1024) {
      setImportError('حجم فایل اکسل حداکثر ۲ مگابایت است.')
      return
    }

    setImportBusy(true)
    try {
      const result = await importProducts(importFile)
      setImportNotice(
        `${formatNumber(result.imported_count)} محصول با موفقیت از فایل اکسل وارد شد.`,
      )
      setImportFile(null)
      setImportInputKey((key) => key + 1)
      setAlertsRound((round) => round + 1)
      setValuationRound((round) => round + 1)
      setMovementRound((round) => round + 1)
    } catch (error) {
      setImportError(
        errorText(error, 'ورود محصولات از فایل اکسل انجام نشد. لطفاً دوباره تلاش کنید.'),
      )
    } finally {
      setImportBusy(false)
    }
  }

  return (
    <WorkspaceShell activePage="reports">
      <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <BellRing size={13} aria-hidden="true" />
            هشدار و گزارش
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            هشدارها، گزارش‌ها و اکسل
          </h2>
          <p className="mt-2 text-sm leading-7 text-slate-500">
            کمبود موجودی، بچ‌های منقضی و نزدیک انقضا را ببینید؛ ارزش موجودی و حرکات انبار را
            بررسی کنید و خروجی اکسل بگیرید یا محصولات را از فایل اکسل استاندارد وارد کنید.
          </p>
        </div>

        <button
          type="button"
          id="reports-refresh"
          onClick={refreshAll}
          disabled={anyLoading}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 lg:self-auto"
        >
          <RefreshCw
            size={15}
            className={anyLoading ? 'animate-spin' : ''}
            aria-hidden="true"
          />
          {anyLoading ? 'در حال به‌روزرسانی...' : 'به‌روزرسانی همه'}
        </button>
      </section>

      {!canReport && (
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-xs leading-6 text-emerald-800">
          <ShieldCheck size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>
            شما به هشدارهای موجودی دسترسی دارید. گزارش‌های ارزش موجودی و حرکات انبار، خروجی اکسل
            و ورود گروهی محصولات فقط برای مالک و مدیر داروخانه در دسترس است.
          </span>
        </div>
      )}

      <div
        role="tablist"
        aria-label="بخش‌های هشدار و گزارش"
        className="mt-6 flex gap-2 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        {visibleTabs.map((tab) => {
          const Icon = tab.icon
          const selected = effectiveTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`reports-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`reports-panel-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={[
                'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 sm:px-4',
                selected
                  ? 'bg-emerald-700 text-white shadow-sm shadow-emerald-900/10'
                  : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800',
              ].join(' ')}
            >
              <Icon size={15} aria-hidden="true" />
              {tab.label}
            </button>
          )
        })}
      </div>

      <div
        className="mt-5"
        role="tabpanel"
        id={`reports-panel-${effectiveTab}`}
        aria-labelledby={`reports-tab-${effectiveTab}`}
      >
        {effectiveTab === 'alerts' && <AlertsPanel state={alertsState} onRefresh={refreshAlerts} />}

        {effectiveTab === 'valuation' && (
          <ValuationPanel
            state={valuationState}
            onRetry={refreshValuation}
            onOpenExcel={() => setActiveTab('excel')}
          />
        )}

        {effectiveTab === 'movements' && (
          <MovementsPanel
            state={movementState}
            draft={movementDraft}
            years={movementYears}
            formError={movementFormError}
            downloading={downloadBusy === 'movements'}
            downloadError={downloadError}
            downloadNotice={downloadNotice}
            onDownload={handleDownloadMovements}
            onChangeDraft={updateMovementDraft}
            onApplyRange={handleApplyRange}
            onResetRange={handleResetRange}
            onRetry={refreshMovements}
          />
        )}

        {effectiveTab === 'excel' && (
          <div className="space-y-5">
            <FormNotice message={downloadNotice} />
            <FormAlert message={downloadError ?? undefined} />

            <div className="grid items-start gap-5 lg:grid-cols-2">
              <section
                aria-labelledby="excel-valuation-title"
                className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
              >
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/10">
                    <FileSpreadsheet size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 id="excel-valuation-title" className="text-base font-extrabold text-slate-900">
                      خروجی اکسل ارزش موجودی
                    </h3>
                    <p className="mt-1 text-xs leading-6 text-slate-500">
                      فهرست محصولات دارای موجودی با قیمت خرید، موجودی کل، قابل فروش، منقضی، نزدیک
                      انقضا و ارزش به تومان، همراه با شیت خلاصه. تاریخ‌ها شمسی و فایل راست‌به‌چپ
                      هستند.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  id="excel-download-valuation"
                  onClick={handleDownloadValuation}
                  disabled={downloadBusy !== null}
                  className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {downloadBusy === 'valuation' ? (
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download size={16} aria-hidden="true" />
                  )}
                  {downloadBusy === 'valuation'
                    ? 'در حال تهیه فایل...'
                    : 'دریافت فایل اکسل ارزش موجودی'}
                </button>
              </section>

              <section
                aria-labelledby="excel-batches-title"
                className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
              >
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10">
                    <Boxes size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 id="excel-batches-title" className="text-base font-extrabold text-slate-900">
                      خروجی اکسل بچ‌های موجودی
                    </h3>
                    <p className="mt-1 text-xs leading-6 text-slate-500">
                      فهرست بچ‌ها با شماره بچ، تاریخ انقضای شمسی، وضعیت انقضا، روز تا انقضا،
                      موجودی، بارکد و مکان قفسه. می‌توانید خروجی را با جستجو و وضعیت محدود کنید.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleDownloadBatches} className="mt-5 space-y-3">
                  <div>
                    <label
                      htmlFor="excel-batch-search"
                      className="mb-1.5 block text-xs font-bold text-slate-700"
                    >
                      جستجو (اختیاری)
                    </label>
                    <input
                      id="excel-batch-search"
                      name="batch_export_search"
                      type="text"
                      autoComplete="off"
                      maxLength={100}
                      placeholder="نام دارو، بارکد، شماره بچ یا قفسه..."
                      value={batchExportSearch}
                      onChange={(event) => setBatchExportSearch(event.target.value)}
                      className={inputClass(false)}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="excel-batch-status"
                      className="mb-1.5 block text-xs font-bold text-slate-700"
                    >
                      وضعیت بچ‌ها
                    </label>
                    <select
                      id="excel-batch-status"
                      name="batch_export_status"
                      value={batchExportStatus}
                      onChange={(event) => setBatchExportStatus(event.target.value as BatchFilter)}
                      className={inputClass(false)}
                    >
                      {batchExportStatusOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    id="excel-download-batches"
                    disabled={downloadBusy !== null}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {downloadBusy === 'batches' ? (
                      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Download size={16} aria-hidden="true" />
                    )}
                    {downloadBusy === 'batches'
                      ? 'در حال تهیه فایل...'
                      : 'دریافت فایل اکسل بچ‌ها'}
                  </button>
                </form>
              </section>
            </div>

            <section
              aria-labelledby="excel-movements-title"
              className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
                    <History size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 id="excel-movements-title" className="text-base font-extrabold text-slate-900">
                      خروجی اکسل حرکات انبار
                    </h3>
                    <p className="mt-1 text-xs leading-6 text-slate-500">
                      خروجی حرکات برای بازه انتخاب‌شده در زبانه «حرکات انبار»:{' '}
                      {movementQuery.from_date && movementQuery.to_date
                        ? `از ${formatExpiryJalali(movementQuery.from_date)} تا ${formatExpiryJalali(movementQuery.to_date)}`
                        : '۳۰ روز اخیر'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  id="excel-download-movements"
                  onClick={handleDownloadMovements}
                  disabled={downloadBusy !== null || movementState.loading}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-xs font-bold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {downloadBusy === 'movements' ? (
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download size={16} aria-hidden="true" />
                  )}
                  {downloadBusy === 'movements'
                    ? 'در حال تهیه فایل...'
                    : 'دریافت اکسل حرکات این بازه'}
                </button>
              </div>
            </section>

            <section
              aria-labelledby="excel-import-title"
              className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
            >
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
                  <FileUp size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3 id="excel-import-title" className="text-base font-extrabold text-slate-900">
                    ورود گروهی محصولات از اکسل
                  </h3>
                  <p className="mt-1 text-xs leading-6 text-slate-500">
                    چند محصول را یک‌جا از فایل اکسل قالب استاندارد وارد کنید. اعتبارسنجی همه ردیف‌ها
                    پیش از ثبت انجام می‌شود؛ اگر ردیفی خطا داشته باشد، هیچ محصولی وارد نمی‌شود.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
                  <p className="text-xs font-extrabold text-slate-800">مراحل ورود محصولات</p>
                  <ol className="mt-3 space-y-2.5 text-xs leading-6 text-slate-600">
                    <li className="flex gap-2">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-700 text-[10px] font-extrabold text-white">
                        {toPersianDigits(1)}
                      </span>
                      <span>قالب استاندارد اکسل محصولات را دانلود کنید.</span>
                    </li>
                    <li className="flex gap-2">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-700 text-[10px] font-extrabold text-white">
                        {toPersianDigits(2)}
                      </span>
                      <span>
                        ردیف‌ها را تکمیل کنید؛ فقط «نام محصول» الزامی است. قیمت خرید و قیمت فروش
                        را به تومان و نقطه سفارش را به عدد وارد کنید.
                      </span>
                    </li>
                    <li className="flex gap-2">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-700 text-[10px] font-extrabold text-white">
                        {toPersianDigits(3)}
                      </span>
                      <span>فایل را انتخاب و دکمه «ورود محصولات» را بزنید.</span>
                    </li>
                  </ol>
                  <button
                    type="button"
                    id="excel-download-template"
                    onClick={handleDownloadTemplate}
                    disabled={downloadBusy !== null}
                    className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-xs font-bold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {downloadBusy === 'template' ? (
                      <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Download size={15} aria-hidden="true" />
                    )}
                    {downloadBusy === 'template'
                      ? 'در حال تهیه قالب...'
                      : 'دانلود قالب اکسل محصولات'}
                  </button>
                  <ul className="mt-4 space-y-1.5 text-[11px] leading-5 text-slate-500">
                    <li>• فقط فایل با پسوند xlsx و حجم حداکثر ۲ مگابایت پذیرفته می‌شود.</li>
                    <li>• حداکثر ۵۰۰ محصول در هر فایل و حداکثر ۲۰ خطا نمایش داده می‌شود.</li>
                    <li>
                      • بارکد تکراری در فایل یا بارکد ثبت‌شده در همین داروخانه پذیرفته نمی‌شود.
                    </li>
                    <li>
                      • قیمت‌ها به تومان وارد و به ریال ذخیره می‌شوند؛ همه ردیف‌ها یک‌جا و فقط در
                      صورت نداشتن خطا ثبت می‌شوند.
                    </li>
                  </ul>
                </div>

                <form
                  onSubmit={handleImport}
                  noValidate
                  className="rounded-2xl border border-slate-200/80 bg-white p-4"
                >
                  <FormNotice message={importNotice} />
                  {importError && (
                    <div
                      role="alert"
                      className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs leading-6 text-rose-800"
                    >
                      <AlertTriangle size={15} className="mt-1 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 whitespace-pre-line break-words">{importError}</span>
                    </div>
                  )}

                  <span className="mb-1.5 block text-xs font-bold text-slate-700">
                    فایل اکسل محصولات
                  </span>
                  <input
                    key={importInputKey}
                    id="import-file"
                    name="file"
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    aria-label="انتخاب فایل اکسل محصولات"
                    aria-describedby="import-file-hint"
                    onChange={(event) => {
                      setImportFile(event.target.files?.[0] ?? null)
                      setImportError(null)
                      setImportNotice(null)
                    }}
                    disabled={importBusy}
                    className="peer sr-only"
                  />
                  <label
                    htmlFor="import-file"
                    className={[
                      'flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-3 text-center outline-none transition-colors peer-focus-visible:border-emerald-600 peer-focus-visible:ring-4 peer-focus-visible:ring-emerald-100',
                      importBusy
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-60'
                        : 'cursor-pointer border-slate-300 bg-slate-50 hover:border-emerald-400 hover:bg-emerald-50/40',
                    ].join(' ')}
                  >
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm">
                      <FileSpreadsheet size={15} aria-hidden="true" />
                      انتخاب فایل اکسل
                    </span>
                    <span className="mt-1 text-[11px] leading-5 text-slate-500">
                      فقط فایل xlsx با قالب استاندارد، حداکثر ۲ مگابایت
                    </span>
                  </label>
                  <p id="import-file-hint" className="mt-1.5 text-[11px] leading-5 text-slate-500">
                    {importFile
                      ? `فایل انتخاب‌شده: ${importFile.name} (${formatNumber(Math.max(1, Math.ceil(importFile.size / 1024)))} کیلوبایت)`
                      : 'فایلی انتخاب نشده است. فایل xlsx ساخته‌شده با قالب استاندارد را انتخاب کنید.'}
                  </p>

                  <button
                    type="submit"
                    id="import-products-submit"
                    disabled={importBusy}
                    className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {importBusy ? (
                      <>
                        <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                        در حال بررسی و ورود محصولات...
                      </>
                    ) : (
                      <>
                        <FileUp size={16} aria-hidden="true" />
                        ورود محصولات
                      </>
                    )}
                  </button>
                  <p className="mt-3 text-[11px] leading-5 text-slate-500">
                    پس از ورود موفق، فهرست محصولات، هشدارها و گزارش‌ها به‌روزرسانی می‌شوند.
                  </p>
                </form>
              </div>
            </section>
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
