import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Copy,
  History,
  Info,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingDown,
  Users,
  Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

import { useAuth } from '../auth/useAuth'
import FormAlert from '../components/FormAlert'
import FormNotice from '../components/FormNotice'
import WorkspaceShell from '../components/WorkspaceShell'
import {
  EmptyBlock,
  ErrorBlock,
  LoadingBlock,
  MetricCard,
} from '../components/StateBlocks'
import {
  ApiError,
  addLoyaltyTransaction,
  createCustomer,
  createIntegrationApiKey,
  createSupplier,
  getInventoryAnalysis,
  listCustomers,
  listIntegrationApiKeys,
  listLoyaltyTransactions,
  listSuppliers,
  revokeIntegrationApiKey,
  updateCustomer,
  updateSupplier,
} from '../lib/api'
import type {
  Customer,
  CustomerStatus,
  IntegrationApiKey,
  InventoryAnalysis,
  LoyaltyTransaction,
  LoyaltyTransactionType,
  Supplier,
  SupplierStatus,
} from '../lib/api'
import {
  formatExpiryJalali,
  formatIrrAsToman,
  formatJalaliDateTime,
  formatMobileForDisplay,
  formatNumber,
  normalizeIranianMobile,
  parseNonNegativeInteger,
  parseSignedInteger,
  toPersianDigits,
} from '../lib/format'
import { roleLabels } from '../lib/labels'
import { inputClass } from '../lib/styles'

type TabKey = 'analysis' | 'suppliers' | 'customers' | 'integrations'

const MAX_LOYALTY_POINTS = 10_000_000

const selectClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-50'

const thClass = 'whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-bold text-slate-500'
const tdClass = 'px-3 py-3 align-top text-xs leading-6 text-slate-700'

const secondaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

const primaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-900/15 transition hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60'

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

// ---------------------------------------------------------------------------
// Inventory analysis (owner / manager)
// ---------------------------------------------------------------------------

const analysisWindowOptions = [7, 30, 90, 180]

function AnalysisTab() {
  const [windowDays, setWindowDays] = useState(30)
  const [reloadKey, setReloadKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<InventoryAnalysis | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getInventoryAnalysis(windowDays, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setData(result)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setData(null)
        setError(errorText(err, 'دریافت تحلیل موجودی انجام نشد؛ دوباره تلاش کنید.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [windowDays, reloadKey])

  const toolbar = (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <Sparkles size={18} className="text-emerald-700" aria-hidden="true" />
            تحلیل موجودی داروخانه
          </h2>
          <p className="mt-1.5 text-xs leading-6 text-slate-500">
            این تحلیل به‌صورت قاعده‌محور و فقط از داده‌های ثبت‌شده همین داروخانه محاسبه
            می‌شود؛ هیچ مدل زبانی خارجی یا داده‌ای از داروخانه‌های دیگر در آن به کار نمی‌رود.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-44">
            <FieldLabel htmlFor="analysis-window">بازه بررسی کاهش موجودی</FieldLabel>
            <select
              id="analysis-window"
              value={windowDays}
              onChange={(event) => {
                const nextWindowDays = Number(event.target.value)
                if (nextWindowDays === windowDays) return
                setLoading(true)
                setError(null)
                setData(null)
                setWindowDays(nextWindowDays)
              }}
              className={selectClass}
            >
              {analysisWindowOptions.map((days) => (
                <option key={days} value={days}>
                  {toPersianDigits(days)} روز گذشته
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError(null)
              setData(null)
              setReloadKey((key) => key + 1)
            }}
            className={secondaryButtonClass}
            aria-label="به‌روزرسانی تحلیل موجودی"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            به‌روزرسانی
          </button>
        </div>
      </div>
    </section>
  )

  if (loading) {
    return (
      <div className="space-y-5">
        {toolbar}
        <LoadingBlock
          label="در حال محاسبه تحلیل موجودی..."
          hint="کمبودها، ریسک انقضا، موجودی راکد و کیفیت داده‌ها از داده‌های واقعی شما محاسبه می‌شوند."
        />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="space-y-5">
        {toolbar}
        <ErrorBlock
          message={error ?? 'دریافت تحلیل موجودی انجام نشد.'}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      </div>
    )
  }

  const { summary } = data
  const totalShortage = data.reorder_recommendations.reduce(
    (total, item) => total + item.shortage,
    0,
  )
  const totalRecommended = data.reorder_recommendations.reduce(
    (total, item) => total + item.recommended_order_quantity,
    0,
  )

  return (
    <div className="space-y-5">
      {toolbar}

      <section
        className="flex flex-col gap-3 rounded-3xl border border-emerald-200/80 bg-emerald-50/70 p-5 sm:flex-row sm:items-start sm:justify-between"
        aria-label="راهنمای تحلیل"
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div>
            <p className="text-xs font-extrabold text-emerald-900">تحلیل قطعی (قاعده‌محور) — بدون مدل زبانی خارجی</p>
            <p className="mt-1 text-xs leading-6 text-emerald-900/80">{data.disclaimer}</p>
          </div>
        </div>
        <div className="shrink-0 rounded-2xl bg-white/80 px-3 py-2 text-[11px] leading-5 text-emerald-900 ring-1 ring-inset ring-emerald-600/10">
          <p>
            تاریخ تحلیل: <span className="font-bold">{formatExpiryJalali(data.generated_for_date)}</span>
          </p>
          <p className="mt-0.5">
            پنجره: <span className="font-bold">{toPersianDigits(data.window_days)} روز</span> ·
            نزدیک انقضا: <span className="font-bold">{toPersianDigits(data.near_expiry_days)} روز</span>
          </p>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="خلاصه تحلیل">
        <MetricCard
          title="محصولات فعال"
          value={formatNumber(summary.active_products)}
          caption={`${formatNumber(summary.archived_products)} محصول در بایگانی · ${formatNumber(summary.in_stock_batches)} بچ دارای موجودی`}
          icon={Sparkles}
          tone="emerald"
        />
        <MetricCard
          title="ارزش موجودی (قیمت خرید)"
          value={`${formatIrrAsToman(summary.inventory_value_irr)} تومان`}
          caption={
            summary.unpriced_products > 0
              ? `${formatNumber(summary.unpriced_products)} محصول دارای موجودی، قیمت خرید ندارد و در ارزش محاسبه نشده است.`
              : 'قیمت خرید همه محصولات دارای موجودی ثبت شده است.'
          }
          icon={Wallet}
          tone="sky"
        />
        <MetricCard
          title="محصولات زیر نقطه سفارش"
          value={formatNumber(summary.low_stock_products)}
          caption={`مجموع کمبود ${formatNumber(totalShortage)} واحد · مجموع پیشنهاد سفارش ${formatNumber(totalRecommended)} واحد`}
          icon={TrendingDown}
          tone="amber"
        />
        <MetricCard
          title="ریسک انقضا"
          value={`${formatNumber(summary.expired_batches)} منقضی · ${formatNumber(summary.near_expiry_batches)} نزدیک انقضا`}
          caption={`ارزش کالاهای قیمت‌دار: ${formatIrrAsToman(summary.expired_value_irr + summary.near_expiry_value_irr)} تومان`}
          icon={CalendarClock}
          tone="rose"
        />
        <MetricCard
          title="موجودی راکد (بدون کاهش ثبت‌شده)"
          value={`${formatNumber(summary.dead_stock_products)} محصول`}
          caption={`ارزش کالاهای قیمت‌دار راکد: ${formatIrrAsToman(summary.dead_stock_value_irr)} تومان`}
          icon={Archive}
          tone="slate"
        />
        <MetricCard
          title="بدون قیمت خرید"
          value={`${formatNumber(summary.unpriced_products)} محصول`}
          caption="محصولات دارای موجودی که قیمت خرید آن‌ها ثبت نشده است."
          icon={Info}
          tone="slate"
        />
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Sparkles size={16} className="text-emerald-700" aria-hidden="true" />
          بینش‌های قاعده‌محور
        </h3>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">
          این جمله‌ها به‌صورت خودکار از همین اعداد ساخته شده‌اند و توصیه درمانی یا دارویی نیستند.
        </p>
        <ol className="mt-4 space-y-3">
          {data.insights.map((insight, index) => (
            <li key={index} className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-50 text-[11px] font-extrabold text-emerald-700">
                {toPersianDigits(index + 1)}
              </span>
              <p className="text-xs leading-6 text-slate-700">{insight}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <h3 className="text-sm font-extrabold text-slate-900">پیشنهاد سفارش مجدد</h3>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">
          محصولات فعالی که موجودی قابل فروش آن‌ها کمتر از نقطه سفارش است. مقدار پیشنهادی
          برابر بیشترین مقدار بین «کمبود تا نقطه سفارش» و «کاهش موجودی ثبت‌شده در بازه انتخابی» است.
        </p>
        {data.reorder_recommendations.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              icon={CheckCircle2}
              title="محصولی زیر نقطه سفارش نیست"
              description="همه محصولات فعال، موجودی قابل فروش کافی نسبت به نقطه سفارش خود دارند."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl ring-1 ring-inset ring-slate-200/80">
            <table className="min-w-[760px] w-full divide-y divide-slate-100 text-right">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className={thClass}>محصول</th>
                  <th className={thClass}>موجودی قابل فروش</th>
                  <th className={thClass}>نقطه سفارش</th>
                  <th className={thClass}>کمبود</th>
                  <th className={thClass}>کاهش ثبت‌شده در بازه</th>
                  <th className={thClass}>مقدار پیشنهادی سفارش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.reorder_recommendations.map((item) => (
                  <tr key={item.product_id}>
                    <td className={`${tdClass} font-bold text-slate-800`}>
                      <span>{item.product_name}</span>
                      {item.product_generic_name && (
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-400" dir="ltr">
                          {item.product_generic_name}
                        </span>
                      )}
                    </td>
                    <td className={tdClass}>
                      {formatNumber(item.sellable_quantity)} {item.product_unit}
                    </td>
                    <td className={tdClass}>{formatNumber(item.reorder_point)}</td>
                    <td className={`${tdClass} font-bold text-rose-700`}>
                      {formatNumber(item.shortage)}
                    </td>
                    <td className={tdClass}>{formatNumber(item.recent_reduction_quantity)}</td>
                    <td className={`${tdClass} font-extrabold text-emerald-700`}>
                      {formatNumber(item.recommended_order_quantity)} {item.product_unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <h3 className="text-sm font-extrabold text-slate-900">ریسک انقضا بچ‌های دارای موجودی</h3>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">
          بچ‌های منقضی و بچ‌هایی که تا {toPersianDigits(data.near_expiry_days)} روز آینده
          منقضی می‌شوند، بر اساس تاریخ انقضای ثبت‌شده و ساعت تهران.
        </p>
        {data.expiry_risks.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              icon={CalendarClock}
              title="ریسک انقضایی وجود ندارد"
              description="هیچ بچ دارای موجودی منقضی یا نزدیک به انقضا ثبت نشده است."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl ring-1 ring-inset ring-slate-200/80">
            <table className="min-w-[820px] w-full divide-y divide-slate-100 text-right">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className={thClass}>محصول</th>
                  <th className={thClass}>شماره بچ</th>
                  <th className={thClass}>تاریخ انقضا</th>
                  <th className={thClass}>وضعیت</th>
                  <th className={thClass}>فاصله زمانی</th>
                  <th className={thClass}>موجودی</th>
                  <th className={thClass}>ارزش موجودی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.expiry_risks.map((risk) => (
                  <tr key={risk.batch_id}>
                    <td className={`${tdClass} font-bold text-slate-800`}>{risk.product_name}</td>
                    <td className={tdClass} dir="ltr">
                      {risk.batch_number}
                    </td>
                    <td className={`${tdClass} whitespace-nowrap`}>
                      {formatExpiryJalali(risk.expiry_date)}
                    </td>
                    <td className={tdClass}>
                      <span
                        className={
                          risk.expiry_state === 'expired'
                            ? 'inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 ring-1 ring-inset ring-rose-600/10'
                            : 'inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-inset ring-amber-600/10'
                        }
                      >
                        {risk.expiry_state === 'expired' ? 'منقضی' : 'نزدیک انقضا'}
                      </span>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap`}>
                      {risk.days_until_expiry < 0
                        ? `${formatNumber(Math.abs(risk.days_until_expiry))} روز گذشته`
                        : `${formatNumber(risk.days_until_expiry)} روز مانده`}
                    </td>
                    <td className={tdClass}>
                      {formatNumber(risk.quantity_on_hand)} {risk.product_unit}
                    </td>
                    <td className={tdClass}>
                      {risk.stock_value_irr === null
                        ? 'بدون قیمت خرید'
                        : `${formatIrrAsToman(risk.stock_value_irr)} تومان`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-5">
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:col-span-3">
          <h3 className="text-sm font-extrabold text-slate-900">موجودی راکد (بدون کاهش ثبت‌شده)</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">
            محصولات فعال دارای موجودی قابل فروش که در {toPersianDigits(data.window_days)} روز
            گذشته هیچ کاهش موجودی (شمارش یا اصلاح منفی) برای آن‌ها ثبت نشده است. این معیار
            فروش واقعی نیست و فقط نشانه نیاز به بررسی است.
          </p>
          {data.dead_stock.length === 0 ? (
            <div className="mt-4">
              <EmptyBlock
                icon={Archive}
                title="موجودی راکدی پیدا نشد"
                description="همه محصولات فعال دارای موجودی قابل فروش، در بازه انتخابی حداقل یک کاهش موجودی ثبت‌شده داشته‌اند."
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-2xl ring-1 ring-inset ring-slate-200/80">
              <table className="min-w-[480px] w-full divide-y divide-slate-100 text-right">
                <thead className="bg-slate-50/80">
                  <tr>
                    <th className={thClass}>محصول</th>
                    <th className={thClass}>موجودی قابل فروش</th>
                    <th className={thClass}>ارزش موجودی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.dead_stock.map((row) => (
                    <tr key={row.product_id}>
                      <td className={`${tdClass} font-bold text-slate-800`}>{row.product_name}</td>
                      <td className={tdClass}>
                        {formatNumber(row.sellable_quantity)} {row.product_unit}
                      </td>
                      <td className={tdClass}>
                        {row.stock_value_irr === null
                          ? 'بدون قیمت خرید'
                          : `${formatIrrAsToman(row.stock_value_irr)} تومان`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:col-span-2">
          <h3 className="text-sm font-extrabold text-slate-900">کیفیت داده‌های کاتالوگ</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">
            تعداد محصولات فعالی که فیلدهای مهم آن‌ها تکمیل نشده است.
          </p>
          <dl className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70">
              <dt className="text-xs font-bold text-slate-600">فاقد قیمت خرید</dt>
              <dd className="text-sm font-extrabold text-slate-900">
                {formatNumber(data.data_quality.active_products_missing_purchase_price)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70">
              <dt className="text-xs font-bold text-slate-600">فاقد قیمت فروش</dt>
              <dd className="text-sm font-extrabold text-slate-900">
                {formatNumber(data.data_quality.active_products_missing_selling_price)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70">
              <dt className="text-xs font-bold text-slate-600">فاقد بارکد</dt>
              <dd className="text-sm font-extrabold text-slate-900">
                {formatNumber(data.data_quality.active_products_missing_barcode)}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Suppliers (view: all staff, manage: owner / manager)
// ---------------------------------------------------------------------------

type SupplierFormState = {
  name: string
  contact_name: string
  phone: string
  email: string
  address: string
  notes: string
}

const emptySupplierForm: SupplierFormState = {
  name: '',
  contact_name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
}

function SuppliersTab({ canManage }: { canManage: boolean }) {
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState<SupplierStatus>('active')
  const [reloadKey, setReloadKey] = useState(0)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<SupplierFormState>(emptySupplierForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listSuppliers({ search: appliedSearch, status }, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setSuppliers(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت فهرست تأمین‌کنندگان انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [appliedSearch, status, reloadKey])

  function updateField(field: keyof SupplierFormState, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }))
  }

  function openCreate() {
    setEditingId(null)
    setForm(emptySupplierForm)
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function openEdit(supplier: Supplier) {
    setEditingId(supplier.id)
    setForm({
      name: supplier.name,
      contact_name: supplier.contact_name ?? '',
      phone: supplier.phone ?? '',
      email: supplier.email ?? '',
      address: supplier.address ?? '',
      notes: supplier.notes ?? '',
    })
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError(null)
    setForm(emptySupplierForm)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const name = form.name.trim()
    if (name.length < 2) {
      setFormError('نام تأمین‌کننده باید حداقل ۲ نویسه باشد.')
      return
    }
    const payload = {
      name,
      contact_name: trimOrNull(form.contact_name),
      phone: trimOrNull(form.phone),
      email: trimOrNull(form.email),
      address: trimOrNull(form.address),
      notes: trimOrNull(form.notes),
    }
    setSaving(true)
    try {
      if (editingId) {
        await updateSupplier(editingId, payload)
        setNotice('اطلاعات تأمین‌کننده به‌روزرسانی شد.')
      } else {
        await createSupplier(payload)
        setNotice('تأمین‌کننده جدید ثبت شد.')
      }
      closeForm()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setFormError(errorText(err, 'ذخیره تأمین‌کننده انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setSaving(false)
    }
  }

  async function toggleArchive(supplier: Supplier) {
    setRowError(null)
    setNotice(null)
    setRowBusyId(supplier.id)
    try {
      await updateSupplier(supplier.id, { is_archived: !supplier.is_archived })
      setNotice(
        supplier.is_archived
          ? `تأمین‌کننده «${supplier.name}» بازگردانی شد.`
          : `تأمین‌کننده «${supplier.name}» بایگانی شد.`,
      )
      if (editingId === supplier.id) closeForm()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setRowError(errorText(err, 'تغییر وضعیت تأمین‌کننده انجام نشد.'))
    } finally {
      setRowBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      {!canManage && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs leading-6 text-sky-800">
          <Info size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>
            شما امکان مشاهده فهرست تأمین‌کنندگان را دارید؛ افزودن، ویرایش و بایگانی فقط توسط
            مالک یا مدیر داروخانه انجام می‌شود.
          </span>
        </div>
      )}

      <FormNotice message={notice} />
      <FormAlert message={rowError ?? undefined} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <form
            className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              setLoading(true)
              setError(null)
              setAppliedSearch(search.trim())
              setReloadKey((key) => key + 1)
            }}
          >
            <div className="min-w-0 flex-1">
              <FieldLabel htmlFor="supplier-search">جستجو در تأمین‌کنندگان</FieldLabel>
              <div className="flex gap-2">
                <input
                  id="supplier-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="نام، رابط، تلفن، ایمیل یا نشانی"
                  className={inputClass(false)}
                />
                <button type="submit" className={secondaryButtonClass} aria-label="جستجوی تأمین‌کننده">
                  <Search size={15} aria-hidden="true" />
                  جستجو
                </button>
              </div>
            </div>
            <div className="sm:w-40">
              <FieldLabel htmlFor="supplier-status">وضعیت</FieldLabel>
              <select
                id="supplier-status"
                value={status}
                onChange={(event) => {
                  const nextStatus = event.target.value as SupplierStatus
                  if (nextStatus === status) return
                  setLoading(true)
                  setError(null)
                  setStatus(nextStatus)
                }}
                className={selectClass}
              >
                <option value="active">فعال</option>
                <option value="archived">بایگانی‌شده</option>
                <option value="all">همه</option>
              </select>
            </div>
          </form>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                setError(null)
                setReloadKey((key) => key + 1)
              }}
              className={secondaryButtonClass}
              aria-label="به‌روزرسانی فهرست تأمین‌کنندگان"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              به‌روزرسانی
            </button>
            {canManage && (
              <button type="button" onClick={openCreate} className={primaryButtonClass}>
                <Plus size={15} aria-hidden="true" />
                افزودن تأمین‌کننده
              </button>
            )}
          </div>
        </div>
      </section>

      {formOpen && canManage && (
        <section className="rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingId ? 'ویرایش تأمین‌کننده' : 'ثبت تأمین‌کننده جدید'}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                این اطلاعات فقط برای همین داروخانه ذخیره می‌شود و برای داروخانه‌های دیگر نمایش داده نمی‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              بستن
            </button>
          </div>

          <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
            <FormAlert message={formError ?? undefined} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="supplier-name">نام تأمین‌کننده *</FieldLabel>
                <input
                  id="supplier-name"
                  value={form.name}
                  onChange={(event) => updateField('name', event.target.value)}
                  maxLength={150}
                  placeholder="مثلاً پخش البرز"
                  className={inputClass(false)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="supplier-contact">نام رابط</FieldLabel>
                <input
                  id="supplier-contact"
                  value={form.contact_name}
                  onChange={(event) => updateField('contact_name', event.target.value)}
                  maxLength={100}
                  placeholder="نام و نام خانوادگی مسئول فروش"
                  className={inputClass(false)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="supplier-phone">شماره تماس</FieldLabel>
                <input
                  id="supplier-phone"
                  value={form.phone}
                  onChange={(event) => updateField('phone', event.target.value)}
                  maxLength={30}
                  placeholder="۰۲۱-۸۸۸۸۸۸۸۸"
                  className={inputClass(false)}
                  dir="ltr"
                  inputMode="tel"
                />
              </div>
              <div>
                <FieldLabel htmlFor="supplier-email">ایمیل</FieldLabel>
                <input
                  id="supplier-email"
                  type="email"
                  value={form.email}
                  onChange={(event) => updateField('email', event.target.value)}
                  maxLength={254}
                  placeholder="sales@example.com"
                  className={`${inputClass(false)} text-left`}
                  dir="ltr"
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="supplier-address">نشانی</FieldLabel>
                <input
                  id="supplier-address"
                  value={form.address}
                  onChange={(event) => updateField('address', event.target.value)}
                  maxLength={300}
                  placeholder="شهر، خیابان و پلاک"
                  className={inputClass(false)}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="supplier-notes">یادداشت</FieldLabel>
                <textarea
                  id="supplier-notes"
                  value={form.notes}
                  onChange={(event) => updateField('notes', event.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="مثلاً زمان‌بندی ارسال یا شرایط تسویه"
                  className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className={primaryButtonClass}>
                {saving ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={15} aria-hidden="true" />
                )}
                {editingId ? 'ذخیره تغییرات' : 'ثبت تأمین‌کننده'}
              </button>
              <button type="button" onClick={closeForm} className={secondaryButtonClass}>
                انصراف
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <LoadingBlock label="در حال دریافت تأمین‌کنندگان..." />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : suppliers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={Users}
            title="تأمین‌کننده‌ای پیدا نشد"
            description={
              appliedSearch || status !== 'active'
                ? 'برای این جستجو یا فیلتر وضعیت، تأمین‌کننده‌ای ثبت نشده است. فیلتر را تغییر دهید.'
                : canManage
                  ? 'هنوز تأمین‌کننده‌ای ثبت نشده است؛ با دکمه «افزودن تأمین‌کننده» اولین مورد را اضافه کنید.'
                  : 'هنوز تأمین‌کننده‌ای برای این داروخانه ثبت نشده است.'
            }
          />
        </div>
      ) : (
        <section className="overflow-x-auto rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-inset ring-slate-200/80">
          <table className="min-w-[820px] w-full divide-y divide-slate-100 text-right">
            <thead className="bg-slate-50/80">
              <tr>
                <th className={thClass}>نام تأمین‌کننده</th>
                <th className={thClass}>اطلاعات تماس</th>
                <th className={thClass}>نشانی و یادداشت</th>
                <th className={thClass}>وضعیت</th>
                <th className={thClass}>عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((supplier) => (
                <tr key={supplier.id}>
                  <td className={`${tdClass} font-bold text-slate-800`}>{supplier.name}</td>
                  <td className={tdClass}>
                    {supplier.contact_name && <p className="text-slate-700">{supplier.contact_name}</p>}
                    {supplier.phone && (
                      <p className="text-slate-500" dir="ltr">
                        {toPersianDigits(supplier.phone)}
                      </p>
                    )}
                    {supplier.email && (
                      <p className="break-all text-slate-500" dir="ltr">
                        {supplier.email}
                      </p>
                    )}
                    {!supplier.contact_name && !supplier.phone && !supplier.email && (
                      <span className="text-slate-400">ثبت نشده</span>
                    )}
                  </td>
                  <td className={`${tdClass} max-w-xs`}>
                    {supplier.address && <p className="text-slate-600">{supplier.address}</p>}
                    {supplier.notes && <p className="mt-1 text-[11px] text-slate-400">{supplier.notes}</p>}
                    {!supplier.address && !supplier.notes && (
                      <span className="text-slate-400">ثبت نشده</span>
                    )}
                  </td>
                  <td className={tdClass}>
                    <span
                      className={
                        supplier.is_archived
                          ? 'inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600'
                          : 'inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10'
                      }
                    >
                      {supplier.is_archived ? 'بایگانی‌شده' : 'فعال'}
                    </span>
                  </td>
                  <td className={tdClass}>
                    {canManage ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(supplier)}
                          className={secondaryButtonClass}
                          aria-label={`ویرایش ${supplier.name}`}
                        >
                          <Pencil size={13} aria-hidden="true" />
                          ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleArchive(supplier)}
                          disabled={rowBusyId === supplier.id}
                          className={secondaryButtonClass}
                          aria-label={`${supplier.is_archived ? 'بازگردانی' : 'بایگانی'} ${supplier.name}`}
                        >
                          {rowBusyId === supplier.id ? (
                            <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                          ) : supplier.is_archived ? (
                            <RotateCcw size={13} aria-hidden="true" />
                          ) : (
                            <Archive size={13} aria-hidden="true" />
                          )}
                          {supplier.is_archived ? 'بازگردانی' : 'بایگانی'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">فقط مشاهده</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Customers and loyalty ledger (all staff)
// ---------------------------------------------------------------------------

type CustomerFormState = {
  full_name: string
  mobile_number: string
  notes: string
}

const emptyCustomerForm: CustomerFormState = {
  full_name: '',
  mobile_number: '',
  notes: '',
}

const loyaltyTypeLabels: Record<LoyaltyTransactionType, string> = {
  earn: 'افزودن امتیاز',
  redeem: 'استفاده از امتیاز',
  adjustment: 'اصلاح دستی',
}

const loyaltyTypeTones: Record<LoyaltyTransactionType, string> = {
  earn: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10',
  redeem: 'bg-amber-50 text-amber-800 ring-amber-600/10',
  adjustment: 'bg-sky-50 text-sky-700 ring-sky-600/10',
}

function CustomersTab() {
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState<CustomerStatus>('active')
  const [reloadKey, setReloadKey] = useState(0)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<CustomerFormState>(emptyCustomerForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pointsType, setPointsType] = useState<LoyaltyTransactionType>('earn')
  const [pointsAmount, setPointsAmount] = useState('')
  const [pointsNote, setPointsNote] = useState('')
  const [pointsError, setPointsError] = useState<string | null>(null)
  const [pointsSaving, setPointsSaving] = useState(false)

  const [ledger, setLedger] = useState<LoyaltyTransaction[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [ledgerError, setLedgerError] = useState<string | null>(null)
  const [ledgerKey, setLedgerKey] = useState(0)

  const selected = customers.find((customer) => customer.id === selectedId) ?? null

  useEffect(() => {
    const controller = new AbortController()
    listCustomers({ search: appliedSearch, status }, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setCustomers(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت فهرست مشتریان انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [appliedSearch, status, reloadKey])

  useEffect(() => {
    if (!selectedId) {
      return
    }
    const controller = new AbortController()
    listLoyaltyTransactions(selectedId, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setLedger(rows)
        setLedgerError(null)
        setLedgerLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setLedger([])
        setLedgerError(errorText(err, 'دریافت تاریخچه امتیازها انجام نشد.'))
        setLedgerLoading(false)
      })
    return () => controller.abort()
  }, [selectedId, ledgerKey])

  function updateField(field: keyof CustomerFormState, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }))
  }

  function openCreate() {
    setEditingId(null)
    setForm(emptyCustomerForm)
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function openEdit(customer: Customer) {
    setEditingId(customer.id)
    setForm({
      full_name: customer.full_name,
      mobile_number: customer.mobile_number,
      notes: customer.notes ?? '',
    })
    setFormError(null)
    setNotice(null)
    setRowError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError(null)
    setForm(emptyCustomerForm)
  }

  function closeSelectedCustomer() {
    setSelectedId(null)
    setLedger([])
    setLedgerLoading(false)
    setLedgerError(null)
  }

  function selectCustomer(customer: Customer) {
    setSelectedId(customer.id)
    setPointsType('earn')
    setPointsAmount('')
    setPointsNote('')
    setPointsError(null)
    setLedger([])
    setLedgerLoading(true)
    setLedgerError(null)
    setLedgerKey((key) => key + 1)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const fullName = form.full_name.trim()
    if (fullName.length < 2) {
      setFormError('نام و نام خانوادگی مشتری باید حداقل ۲ نویسه باشد.')
      return
    }
    const mobile = normalizeIranianMobile(form.mobile_number)
    if (!mobile) {
      setFormError('شماره موبایل معتبر ایرانی وارد کنید؛ مثلاً ۰۹۱۲۳۴۵۶۷۸۹.')
      return
    }
    const payload = {
      full_name: fullName,
      mobile_number: mobile,
      notes: trimOrNull(form.notes),
    }
    setSaving(true)
    try {
      if (editingId) {
        const updated = await updateCustomer(editingId, payload)
        setCustomers((previous) =>
          previous.map((customer) => (customer.id === updated.id ? updated : customer)),
        )
        setNotice('اطلاعات مشتری به‌روزرسانی شد.')
      } else {
        await createCustomer(payload)
        setNotice('مشتری جدید در باشگاه مشتریان ثبت شد.')
      }
      closeForm()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setFormError(errorText(err, 'ذخیره مشتری انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setSaving(false)
    }
  }

  async function toggleArchive(customer: Customer) {
    setRowError(null)
    setNotice(null)
    setRowBusyId(customer.id)
    try {
      await updateCustomer(customer.id, { is_archived: !customer.is_archived })
      setNotice(
        customer.is_archived
          ? `مشتری «${customer.full_name}» بازگردانی شد.`
          : `مشتری «${customer.full_name}» بایگانی شد.`,
      )
      if (editingId === customer.id) closeForm()
      if (selectedId === customer.id) closeSelectedCustomer()
      setReloadKey((key) => key + 1)
    } catch (err) {
      setRowError(errorText(err, 'تغییر وضعیت مشتری انجام نشد.'))
    } finally {
      setRowBusyId(null)
    }
  }

  async function handlePointsSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPointsError(null)
    if (!selected) return
    if (selected.is_archived) {
      setPointsError('امکان ثبت امتیاز برای مشتری بایگانی‌شده وجود ندارد؛ ابتدا مشتری را بازگردانی کنید.')
      return
    }

    let delta: number
    if (pointsType === 'adjustment') {
      const parsed = parseSignedInteger(pointsAmount, MAX_LOYALTY_POINTS)
      if (!parsed.valid || parsed.value === 0) {
        setPointsError('مقدار اصلاح باید یک عدد صحیح غیرصفر بین منفی ۱۰٬۰۰۰٬۰۰۰ تا مثبت ۱۰٬۰۰۰٬۰۰۰ باشد.')
        return
      }
      delta = parsed.value
    } else {
      const parsed = parseNonNegativeInteger(pointsAmount, MAX_LOYALTY_POINTS)
      if (!parsed.valid || parsed.value === null || parsed.value === 0) {
        setPointsError('تعداد امتیاز باید بین ۱ تا ۱۰٬۰۰۰٬۰۰۰ باشد.')
        return
      }
      delta = pointsType === 'earn' ? parsed.value : -parsed.value
    }

    const note = pointsNote.trim()
    if (note.length < 2 || note.length > 300) {
      setPointsError('توضیح دلیل را بین ۲ تا ۳۰۰ نویسه وارد کنید.')
      return
    }

    setPointsSaving(true)
    try {
      const result = await addLoyaltyTransaction(selected.id, {
        transaction_type: pointsType,
        points_delta: delta,
        note,
      })
      setCustomers((previous) =>
        previous.map((customer) =>
          customer.id === result.customer.id ? result.customer : customer,
        ),
      )
      setNotice(
        `امتیاز ثبت شد. موجودی فعلی ${formatNumber(result.customer.loyalty_points)} امتیاز است.`,
      )
      setPointsAmount('')
      setPointsNote('')
      setLedgerKey((key) => key + 1)
    } catch (err) {
      setPointsError(errorText(err, 'ثبت امتیاز انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setPointsSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs leading-6 text-sky-800">
        <Info size={16} className="mt-1 shrink-0" aria-hidden="true" />
        <span>
          باشگاه مشتریان هر داروخانه مستقل است؛ مشتریان فقط برای همین داروخانه ذخیره می‌شوند.
          هر تغییر امتیاز در دفتر امتیازها ثبت می‌شود و قابل ویرایش یا حذف نیست؛ موجودی هر
          مشتری حداکثر می‌تواند ۱۰٬۰۰۰٬۰۰۰ امتیاز باشد.
        </span>
      </div>

      <FormNotice message={notice} />
      <FormAlert message={rowError ?? undefined} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <form
            className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              setLoading(true)
              setError(null)
              setAppliedSearch(search.trim())
              setReloadKey((key) => key + 1)
            }}
          >
            <div className="min-w-0 flex-1">
              <FieldLabel htmlFor="customer-search">جستجوی مشتری</FieldLabel>
              <div className="flex gap-2">
                <input
                  id="customer-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="نام، شماره موبایل یا یادداشت"
                  className={inputClass(false)}
                />
                <button type="submit" className={secondaryButtonClass} aria-label="جستجوی مشتری">
                  <Search size={15} aria-hidden="true" />
                  جستجو
                </button>
              </div>
            </div>
            <div className="sm:w-40">
              <FieldLabel htmlFor="customer-status">وضعیت</FieldLabel>
              <select
                id="customer-status"
                value={status}
                onChange={(event) => {
                  const nextStatus = event.target.value as CustomerStatus
                  if (nextStatus === status) return
                  setLoading(true)
                  setError(null)
                  setStatus(nextStatus)
                }}
                className={selectClass}
              >
                <option value="active">فعال</option>
                <option value="archived">بایگانی‌شده</option>
                <option value="all">همه</option>
              </select>
            </div>
          </form>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                setError(null)
                setReloadKey((key) => key + 1)
              }}
              className={secondaryButtonClass}
              aria-label="به‌روزرسانی فهرست مشتریان"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              به‌روزرسانی
            </button>
            <button type="button" onClick={openCreate} className={primaryButtonClass}>
              <Plus size={15} aria-hidden="true" />
              ثبت مشتری جدید
            </button>
          </div>
        </div>
      </section>

      {formOpen && (
        <section className="rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingId ? 'ویرایش مشتری' : 'ثبت مشتری جدید در باشگاه مشتریان'}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                شماره موبایل به قالب یکسان ۰۹xxxxxxxxx تبدیل و ذخیره می‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              بستن
            </button>
          </div>

          <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
            <FormAlert message={formError ?? undefined} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="customer-full-name">نام و نام خانوادگی *</FieldLabel>
                <input
                  id="customer-full-name"
                  value={form.full_name}
                  onChange={(event) => updateField('full_name', event.target.value)}
                  maxLength={150}
                  placeholder="مثلاً مینا تهرانی"
                  className={inputClass(false)}
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="customer-mobile">شماره موبایل *</FieldLabel>
                <input
                  id="customer-mobile"
                  value={form.mobile_number}
                  onChange={(event) => updateField('mobile_number', event.target.value)}
                  maxLength={30}
                  placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                  className={inputClass(false)}
                  dir="ltr"
                  inputMode="tel"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="customer-notes">یادداشت</FieldLabel>
                <textarea
                  id="customer-notes"
                  value={form.notes}
                  onChange={(event) => updateField('notes', event.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="مثلاً علاقه‌مند به اطلاع‌رسانی تخفیف‌ها"
                  className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className={primaryButtonClass}>
                {saving ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={15} aria-hidden="true" />
                )}
                {editingId ? 'ذخیره تغییرات' : 'ثبت مشتری'}
              </button>
              <button type="button" onClick={closeForm} className={secondaryButtonClass}>
                انصراف
              </button>
            </div>
          </form>
        </section>
      )}

      {selected && (
        <section
          className="rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
          aria-label="ثبت امتیاز و تاریخچه"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Star size={16} className="text-amber-500" aria-hidden="true" />
                امتیازهای {selected.full_name}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                موبایل: <span dir="ltr">{formatMobileForDisplay(selected.mobile_number)}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-2xl bg-amber-50 px-3.5 py-2 text-xs font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/10">
                موجودی فعلی: {formatNumber(selected.loyalty_points)} امتیاز
              </span>
              <button
                type="button"
                onClick={closeSelectedCustomer}
                className={secondaryButtonClass}
              >
                بستن
              </button>
            </div>
          </div>

          {selected.is_archived && (
            <div className="mt-4">
              <FormAlert message="این مشتری بایگانی شده است؛ برای ثبت امتیاز ابتدا او را بازگردانی کنید." />
            </div>
          )}

          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            <form onSubmit={handlePointsSubmit} noValidate className="space-y-4">
              <FormAlert message={pointsError ?? undefined} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="points-type">نوع تغییر</FieldLabel>
                  <select
                    id="points-type"
                    value={pointsType}
                    onChange={(event) => setPointsType(event.target.value as LoyaltyTransactionType)}
                    className={selectClass}
                    disabled={selected.is_archived}
                  >
                    <option value="earn">افزودن امتیاز (خرید)</option>
                    <option value="redeem">استفاده از امتیاز (جایزه)</option>
                    <option value="adjustment">اصلاح دستی</option>
                  </select>
                </div>
                <div>
                  <FieldLabel htmlFor="points-amount">
                    {pointsType === 'adjustment' ? 'تغییر امتیاز (مثبت یا منفی) *' : 'تعداد امتیاز *'}
                  </FieldLabel>
                  <input
                    id="points-amount"
                    value={pointsAmount}
                    onChange={(event) => setPointsAmount(event.target.value)}
                    maxLength={24}
                    placeholder={pointsType === 'adjustment' ? 'مثلاً ۱۰۰ یا ۵۰-' : 'مثلاً ۱۰۰'}
                    className={inputClass(false)}
                    inputMode="numeric"
                    disabled={selected.is_archived}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabel htmlFor="points-note">دلیل تغییر *</FieldLabel>
                  <textarea
                    id="points-note"
                    value={pointsNote}
                    onChange={(event) => setPointsNote(event.target.value)}
                    maxLength={300}
                    rows={2}
                    placeholder="مثلاً خرید حضوری یا تحویل جایزه"
                    className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-50"
                    disabled={selected.is_archived}
                    required
                  />
                </div>
              </div>
              <p className="text-[11px] leading-5 text-slate-500">
                برای «افزودن امتیاز» مقدار مثبت، برای «استفاده از امتیاز» مقدار مثبت (که به‌صورت
                منفی ثبت می‌شود) و برای «اصلاح دستی» مقدار با علامت مثبت یا منفی وارد کنید.
                برداشت بیش از موجودی یا عبور از سقف ۱۰٬۰۰۰٬۰۰۰ امتیاز پذیرفته نمی‌شود.
              </p>
              <button
                type="submit"
                disabled={pointsSaving || selected.is_archived}
                className={primaryButtonClass}
              >
                {pointsSaving ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <History size={15} aria-hidden="true" />
                )}
                ثبت در دفتر امتیازها
              </button>
            </form>

            <div>
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <History size={15} className="text-emerald-700" aria-hidden="true" />
                تاریخچه امتیازها (جدیدترین اول)
              </h4>
              <div className="mt-3">
                {ledgerLoading ? (
                  <p className="flex items-center gap-2 rounded-2xl bg-slate-50 p-4 text-xs text-slate-600">
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    در حال دریافت تاریخچه...
                  </p>
                ) : ledgerError ? (
                  <ErrorBlock
                    message={ledgerError}
                    onRetry={() => {
                      setLedgerLoading(true)
                      setLedgerError(null)
                      setLedgerKey((key) => key + 1)
                    }}
                  />
                ) : ledger.length === 0 ? (
                  <EmptyBlock
                    icon={History}
                    title="هنوز امتیازی ثبت نشده"
                    description="اولین تغییر امتیاز این مشتری با دلیل ثبت می‌شود و در همین فهرست نمایش داده خواهد شد."
                  />
                ) : (
                  <ul className="max-h-96 space-y-2 overflow-y-auto pl-1">
                    {ledger.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-200/70"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${loyaltyTypeTones[entry.transaction_type]}`}
                          >
                            {loyaltyTypeLabels[entry.transaction_type]}
                          </span>
                          <span className="text-xs font-extrabold text-slate-800">
                            {entry.points_delta > 0 ? '+' : '−'}
                            {formatNumber(Math.abs(entry.points_delta))} امتیاز
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-6 text-slate-700">{entry.note}</p>
                        <p className="mt-1 text-[11px] leading-5 text-slate-500">
                          موجودی پس از ثبت: {formatNumber(entry.points_after)} · ثبت توسط{' '}
                          {entry.performed_by_name} ({roleLabels[entry.performed_by_role]})
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock3 size={12} aria-hidden="true" />
                          {formatJalaliDateTime(entry.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <LoadingBlock label="در حال دریافت مشتریان..." />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : customers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={Users}
            title="مشتری‌ای پیدا نشد"
            description={
              appliedSearch || status !== 'active'
                ? 'برای این جستجو یا فیلتر وضعیت، مشتری‌ای ثبت نشده است. فیلتر را تغییر دهید.'
                : 'هنوز مشتری‌ای در باشگاه مشتریان ثبت نشده است؛ با دکمه «ثبت مشتری جدید» شروع کنید.'
            }
          />
        </div>
      ) : (
        <section className="overflow-x-auto rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-inset ring-slate-200/80">
          <table className="min-w-[860px] w-full divide-y divide-slate-100 text-right">
            <thead className="bg-slate-50/80">
              <tr>
                <th className={thClass}>نام مشتری</th>
                <th className={thClass}>شماره موبایل</th>
                <th className={thClass}>امتیاز</th>
                <th className={thClass}>یادداشت</th>
                <th className={thClass}>وضعیت</th>
                <th className={thClass}>عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((customer) => (
                <tr key={customer.id}>
                  <td className={`${tdClass} font-bold text-slate-800`}>{customer.full_name}</td>
                  <td className={`${tdClass} whitespace-nowrap`} dir="ltr">
                    {formatMobileForDisplay(customer.mobile_number)}
                  </td>
                  <td className={tdClass}>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/10">
                      <Star size={12} aria-hidden="true" />
                      {formatNumber(customer.loyalty_points)} امتیاز
                    </span>
                  </td>
                  <td className={`${tdClass} max-w-xs text-slate-500`}>
                    {customer.notes ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className={tdClass}>
                    <span
                      className={
                        customer.is_archived
                          ? 'inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600'
                          : 'inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10'
                      }
                    >
                      {customer.is_archived ? 'بایگانی‌شده' : 'فعال'}
                    </span>
                  </td>
                  <td className={tdClass}>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => selectCustomer(customer)}
                        className={secondaryButtonClass}
                        aria-label={`ثبت امتیاز برای ${customer.full_name}`}
                      >
                        <Star size={13} aria-hidden="true" />
                        امتیازها
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(customer)}
                        className={secondaryButtonClass}
                        aria-label={`ویرایش ${customer.full_name}`}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        ویرایش
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleArchive(customer)}
                        disabled={rowBusyId === customer.id}
                        className={secondaryButtonClass}
                        aria-label={`${customer.is_archived ? 'بازگردانی' : 'بایگانی'} ${customer.full_name}`}
                      >
                        {rowBusyId === customer.id ? (
                          <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                        ) : customer.is_archived ? (
                          <RotateCcw size={13} aria-hidden="true" />
                        ) : (
                          <Archive size={13} aria-hidden="true" />
                        )}
                        {customer.is_archived ? 'بازگردانی' : 'بایگانی'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Integration API keys (owner only)
// ---------------------------------------------------------------------------

type NewSecret = {
  name: string
  apiKey: string
}

function IntegrationsTab() {
  const [keys, setKeys] = useState<IntegrationApiKey[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [name, setName] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newSecret, setNewSecret] = useState<NewSecret | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')

  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    listIntegrationApiKeys(controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setKeys(rows)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(errorText(err, 'دریافت فهرست کلیدهای اتصال انجام نشد.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [reloadKey])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    setNotice(null)
    const trimmed = name.trim()
    if (trimmed.length < 2) {
      setCreateError('نام کلید باید حداقل ۲ نویسه باشد.')
      return
    }
    setCreating(true)
    try {
      const created = await createIntegrationApiKey({ name: trimmed })
      setNewSecret({ name: created.name, apiKey: created.api_key })
      setCopyState('idle')
      setName('')
      setNotice('کلید اتصال جدید ساخته شد. کلید محرمانه فقط همین یک بار نمایش داده می‌شود.')
      setReloadKey((key) => key + 1)
    } catch (err) {
      setCreateError(errorText(err, 'ساخت کلید اتصال انجام نشد؛ دوباره تلاش کنید.'))
    } finally {
      setCreating(false)
    }
  }

  async function copySecret() {
    if (!newSecret) return
    try {
      await navigator.clipboard.writeText(newSecret.apiKey)
      setCopyState('copied')
    } catch {
      setCopyState('error')
    }
  }

  async function revokeKey(key: IntegrationApiKey) {
    setRowError(null)
    setNotice(null)
    setRevokingId(key.id)
    try {
      await revokeIntegrationApiKey(key.id)
      setNotice(`کلید «${key.name}» لغو شد و از این پس درخواست‌های آن رد می‌شود.`)
      setConfirmRevokeId(null)
      setReloadKey((current) => current + 1)
    } catch (err) {
      setRowError(errorText(err, 'لغو کلید اتصال انجام نشد.'))
    } finally {
      setRevokingId(null)
    }
  }

  const apiBase = `${window.location.origin}/api/v1`

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs leading-6 text-sky-800">
        <Info size={16} className="mt-1 shrink-0" aria-hidden="true" />
        <span>
          کلیدهای اتصال فقط برای مالک داروخانه قابل مشاهده و مدیریت هستند. هر کلید فقط اجازه
          خواندن هشدارهای موجودی و تحلیل قاعده‌محور همین داروخانه را می‌دهد و دسترسی نوشتن یا
          دسترسی به سایر داروخانه‌ها ندارد.
        </span>
      </div>

      <FormNotice message={notice} />
      <FormAlert message={rowError ?? undefined} />

      {newSecret && (
        <section
          className="rounded-3xl border border-amber-300 bg-amber-50 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
          aria-label="کلید محرمانه جدید"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-extrabold text-amber-900">
                کلید محرمانه «{newSecret.name}» — فقط همین یک بار نمایش داده می‌شود
              </h3>
              <p className="mt-1 text-xs leading-6 text-amber-900/80">
                این کلید را همین حالا در جای امن نگهداری کنید. پس از بستن این بخش، کلید دیگر
                هرگز نمایش داده نمی‌شود و در پایگاه داده فقط هش آن نگهداری می‌شود. اگر کلید را
                گم کردید، آن را لغو و کلید جدیدی بسازید.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code
                  dir="ltr"
                  className="min-w-0 flex-1 break-all rounded-xl bg-white px-3.5 py-3 text-left font-mono text-xs font-bold text-slate-900 ring-1 ring-inset ring-amber-300 select-all"
                >
                  {newSecret.apiKey}
                </code>
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={copySecret} className={secondaryButtonClass}>
                    {copyState === 'copied' ? (
                      <CheckCircle2 size={14} className="text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy size={14} aria-hidden="true" />
                    )}
                    {copyState === 'copied' ? 'کپی شد' : 'کپی کلید'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewSecret(null)
                      setCopyState('idle')
                    }}
                    className={secondaryButtonClass}
                  >
                    بستن
                  </button>
                </div>
              </div>
              {copyState === 'error' && (
                <p className="mt-2 text-xs leading-5 text-rose-700">
                  کپی خودکار ممکن نشد؛ کلید را دستی انتخاب و کپی کنید.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <KeyRound size={16} className="text-emerald-700" aria-hidden="true" />
          ساخت کلید اتصال جدید
        </h3>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">
          برای هر سامانه بیرونی (مثلاً نرم‌افزار حسابداری یا داشبورد داخلی) یک کلید جداگانه با
          نام مشخص بسازید تا بتوانید دسترسی هر کدام را جداگانه لغو کنید.
        </p>
        <form className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={handleCreate} noValidate>
          <div className="min-w-0 flex-1">
            <FieldLabel htmlFor="api-key-name">نام کلید *</FieldLabel>
            <input
              id="api-key-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="مثلاً اتصال نرم‌افزار حسابداری"
              className={inputClass(false)}
              required
            />
          </div>
          <button type="submit" disabled={creating} className={primaryButtonClass}>
            {creating ? (
              <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <Plus size={15} aria-hidden="true" />
            )}
            ساخت کلید
          </button>
        </form>
        {createError && (
          <div className="mt-4">
            <FormAlert message={createError} />
          </div>
        )}
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">راهنمای استفاده از سرویس‌های خواندنی</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">
              کلید ساخته‌شده را در سرآیند <code dir="ltr">Authorization</code> با پیشوند{' '}
              <code dir="ltr">Bearer</code> قرار دهید. درخواست بدون کلید، کلید نامعتبر یا کلید
              لغوشده پاسخ ۴۰۱ می‌گیرد.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError(null)
              setReloadKey((key) => key + 1)
            }}
            className={secondaryButtonClass}
            aria-label="به‌روزرسانی فهرست کلیدهای اتصال"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            به‌روزرسانی
          </button>
        </div>
        <div className="mt-4 overflow-x-auto rounded-2xl bg-slate-900 p-4 text-left" dir="ltr">
          <code className="block whitespace-pre font-mono text-[11px] leading-6 text-emerald-100">
{`GET ${apiBase}/integrations/feed/alerts
GET ${apiBase}/integrations/feed/inventory-analysis?window_days=30
Authorization: Bearer <API_KEY>`}
          </code>
        </div>
        <ul className="mt-4 space-y-1.5 text-[11px] leading-6 text-slate-500">
          <li>• پنجره تحلیل موجودی بین ۷ تا ۱۸۰ روز قابل تنظیم است (پیش‌فرض ۳۰ روز).</li>
          <li>• هر داروخانه حداکثر ۱۰ کلید فعال می‌تواند داشته باشد و تعداد کلیدهای ساخته‌شده نامحدود نیست.</li>
          <li>
            • در این نسخه محدودیت نرخ درخواست (Rate Limit) پیاده‌سازی نشده است؛ این موضوع به
            عنوان محدودیت شناخته‌شده در مستندات ثبت شده است.
          </li>
          <li>• پاسخ‌ها فقط شامل داده‌های داروخانه صادرکننده کلید است و بین داروخانه‌ها مشترک نیست.</li>
        </ul>
      </section>

      {loading ? (
        <LoadingBlock label="در حال دریافت کلیدهای اتصال..." />
      ) : error ? (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((key) => key + 1)
          }}
        />
      ) : keys.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5">
          <EmptyBlock
            icon={KeyRound}
            title="هنوز کلید اتصالی ساخته نشده است"
            description="اگر می‌خواهید سامانه بیرونی هشدارها یا تحلیل موجودی این داروخانه را بخواند، از فرم بالا اولین کلید را بسازید."
          />
        </div>
      ) : (
        <section className="space-y-3" aria-label="فهرست کلیدهای اتصال">
          {keys.map((key) => (
            <article
              key={key.id}
              className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-extrabold text-slate-900">{key.name}</h4>
                    <span
                      className={
                        key.is_active
                          ? 'inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10'
                          : 'inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600'
                      }
                    >
                      {key.is_active ? 'فعال' : 'لغو‌شده'}
                    </span>
                  </div>
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 ring-1 ring-inset ring-slate-200/70">
                    <span>پیشوند کلید:</span>
                    <code dir="ltr" className="font-mono font-bold text-slate-800">
                      {key.key_prefix}…
                    </code>
                  </p>
                  <dl className="mt-3 grid gap-x-6 gap-y-1 text-[11px] leading-6 text-slate-500 sm:grid-cols-2">
                    <div>
                      <dt className="inline">دسترسی‌ها: </dt>
                      <dd className="inline font-bold text-slate-700">
                        {key.scopes.includes('alerts:read') ? 'هشدارها ' : ''}
                        {key.scopes.includes('analysis:read') ? '· تحلیل موجودی' : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">ساخته‌شده توسط: </dt>
                      <dd className="inline font-bold text-slate-700">{key.created_by_name}</dd>
                    </div>
                    <div>
                      <dt className="inline">تاریخ ساخت: </dt>
                      <dd className="inline">{formatJalaliDateTime(key.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="inline">آخرین استفاده: </dt>
                      <dd className="inline">
                        {key.last_used_at ? formatJalaliDateTime(key.last_used_at) : 'هنوز استفاده نشده'}
                      </dd>
                    </div>
                    {key.revoked_at && (
                      <div>
                        <dt className="inline">زمان لغو: </dt>
                        <dd className="inline">{formatJalaliDateTime(key.revoked_at)}</dd>
                      </div>
                    )}
                  </dl>
                </div>
                <div className="shrink-0">
                  {key.is_active ? (
                    confirmRevokeId === key.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => revokeKey(key)}
                          disabled={revokingId === key.id}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {revokingId === key.id ? (
                            <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <AlertTriangle size={13} aria-hidden="true" />
                          )}
                          تأیید لغو فوری
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(null)}
                          disabled={revokingId === key.id}
                          className={secondaryButtonClass}
                        >
                          انصراف
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeId(key.id)}
                        className={secondaryButtonClass}
                        aria-label={`لغو کلید ${key.name}`}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        لغو کلید
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] text-slate-400">کلید لغوشده غیرفعال است</span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page shell with role-aware tabs
// ---------------------------------------------------------------------------

const tabLabels: Record<TabKey, string> = {
  analysis: 'تحلیل هوشمند موجودی',
  suppliers: 'تأمین‌کنندگان',
  customers: 'باشگاه مشتریان',
  integrations: 'اتصال‌های بیرونی',
}

export default function IntelligencePage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<TabKey>('analysis')

  if (!user) {
    return null
  }

  const canAnalyze = user.role === 'owner' || user.role === 'manager'
  const canManageSuppliers = canAnalyze
  const isOwner = user.role === 'owner'
  const availableTabs: TabKey[] = [
    ...(canAnalyze ? (['analysis'] as TabKey[]) : []),
    'suppliers',
    'customers',
    ...(isOwner ? (['integrations'] as TabKey[]) : []),
  ]
  const activeTab = availableTabs.includes(tab) ? tab : availableTabs[0]

  return (
    <WorkspaceShell activePage="intelligence">
      <section
        className="relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-emerald-950/10 sm:p-8"
        style={{
          background: 'linear-gradient(135deg, #064e3b 0%, #047857 55%, #0f766e 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -left-16 -top-24 h-64 w-64 rounded-full bg-emerald-300/20 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-50 backdrop-blur-sm">
            <Sparkles size={14} aria-hidden="true" />
            تحلیل قاعده‌محور · بدون مدل زبانی خارجی
          </span>
          <h2 className="mt-4 text-2xl font-extrabold leading-snug tracking-tight sm:text-[1.7rem]">
            تحلیل هوشمند و رشد داروخانه
          </h2>
          <p className="mt-3 text-sm leading-7 text-emerald-50/85">
            تحلیل موجودی با قواعد شفاف و قابل بررسی، مدیریت تأمین‌کنندگان، باشگاه مشتریان با
            دفتر امتیاز تغییرناپذیر و کلیدهای اتصال خواندنی برای سامانه‌های مجاز. همه اعداد از
            داده‌های واقعی داروخانه «{user.pharmacy?.name ?? 'داروخانه'}» محاسبه می‌شوند.
          </p>
          <p className="mt-3 flex items-start gap-2 text-xs leading-6 text-emerald-50/80">
            <ShieldCheck size={15} className="mt-1 shrink-0" aria-hidden="true" />
            این بخش تحلیل و پشتیبانی تصمیم است؛ تشخیص یا توصیه درمانی و دارویی ارائه نمی‌دهد و
            هیچ دارویی، قیمتی یا موجودی‌ای را حدس نمی‌زند.
          </p>
        </div>
      </section>

      <div
        className="mt-6 flex gap-2 overflow-x-auto pb-1"
        role="tablist"
        aria-label="بخش‌های تحلیل هوشمند و رشد"
      >
        {availableTabs.map((key) => {
          const selected = activeTab === key
          return (
            <button
              key={key}
              id={`intelligence-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`intelligence-panel-${key}`}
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

      <div
        id={`intelligence-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`intelligence-tab-${activeTab}`}
        className="mt-4"
      >
        {activeTab === 'analysis' && canAnalyze && <AnalysisTab />}
        {activeTab === 'suppliers' && <SuppliersTab canManage={canManageSuppliers} />}
        {activeTab === 'customers' && <CustomersTab />}
        {activeTab === 'integrations' && isOwner && <IntegrationsTab />}
      </div>
    </WorkspaceShell>
  )
}
