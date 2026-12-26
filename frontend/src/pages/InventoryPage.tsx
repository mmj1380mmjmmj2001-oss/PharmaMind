import {
  AlertTriangle,
  Archive,
  Boxes,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  History,
  LoaderCircle,
  PackagePlus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  Wallet,
  Wrench,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import FormAlert from '../components/FormAlert'
import FormField from '../components/FormField'
import FormNotice from '../components/FormNotice'
import WorkspaceShell from '../components/WorkspaceShell'
import {
  ApiError,
  adjustInventoryBatch,
  countInventoryBatch,
  getInventorySummary,
  listInventoryBatches,
  listProducts,
  listStockMovements,
  receiveStock,
} from '../lib/api'
import type {
  BatchFilter,
  ExpiryStatus,
  InventoryBatch,
  InventorySummary,
  Product,
  StockMovement,
  StockMovementType,
} from '../lib/api'
import {
  formatExpiryJalali,
  formatIrrAsToman,
  formatJalaliDateTime,
  formatNumber,
  formatSignedNumber,
  isJalaliDateBeforeToday,
  jalaliDateToIso,
  jalaliMonthLength,
  jalaliMonths,
  maxStockQuantity,
  parseNonNegativeInteger,
  parseSignedInteger,
  tehranTodayJalali,
  toPersianDigits,
} from '../lib/format'
import { roleLabels } from '../lib/labels'
import { inputClass, primaryButtonClass } from '../lib/styles'

type ReceiptForm = {
  productId: string
  batchNumber: string
  jy: string
  jm: string
  jd: string
  quantity: string
  note: string
}

type ReceiptField = 'productId' | 'batchNumber' | 'expiry' | 'quantity' | 'note'
type ReceiptErrors = Partial<Record<ReceiptField | 'form', string>>
type StatusTab = BatchFilter
type BatchAction = 'count' | 'adjustment'
type MovementTab = StockMovementType | 'all'

type ActionErrors = {
  quantity?: string
  note?: string
  form?: string
}

type ActionPanel = {
  batchId: string
  mode: BatchAction
  quantity: string
  note: string
  errors: ActionErrors
  submitting: boolean
}

const textareaClass = (hasError: boolean) =>
  [
    'block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm leading-6 text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition placeholder:text-slate-400 focus:ring-4 disabled:cursor-not-allowed disabled:bg-slate-50',
    hasError
      ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-100'
      : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-100',
  ].join(' ')

const batchTabs: Array<{ value: StatusTab; label: string }> = [
  { value: 'in_stock', label: 'دارای موجودی' },
  { value: 'expiring_soon', label: 'نزدیک انقضا' },
  { value: 'expired', label: 'منقضی' },
  { value: 'all', label: 'همه بچ‌ها' },
]

const batchStatusLabels: Record<StatusTab, string> = {
  in_stock: 'بچ‌های دارای موجودی',
  expiring_soon: 'بچ‌های نزدیک انقضا',
  expired: 'بچ‌های منقضی',
  all: 'همه بچ‌ها',
}

const movementTabs: Array<{ value: MovementTab; label: string }> = [
  { value: 'all', label: 'همه حرکات' },
  { value: 'receipt', label: 'دریافت' },
  { value: 'count', label: 'شمارش' },
  { value: 'adjustment', label: 'اصلاح' },
]

const expiryLabels: Record<ExpiryStatus, string> = {
  valid: 'معتبر',
  expiring_soon: 'نزدیک انقضا',
  expired: 'منقضی',
}

const expiryBadgeClasses: Record<ExpiryStatus, string> = {
  valid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  expiring_soon: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  expired: 'bg-rose-50 text-rose-700 ring-rose-600/15',
}

const batchCardBorderClasses: Record<ExpiryStatus, string> = {
  valid: 'border-slate-200/80 bg-slate-50/60',
  expiring_soon: 'border-amber-200 bg-amber-50/40',
  expired: 'border-rose-200 bg-rose-50/40',
}

const movementLabels: Record<StockMovementType, string> = {
  receipt: 'دریافت',
  count: 'شمارش',
  adjustment: 'اصلاح',
}

const movementIcons: Record<StockMovementType, LucideIcon> = {
  receipt: PackagePlus,
  count: ClipboardCheck,
  adjustment: Wrench,
}

const movementBadgeClasses: Record<StockMovementType, string> = {
  receipt: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  count: 'bg-sky-50 text-sky-700 ring-sky-600/15',
  adjustment: 'bg-amber-50 text-amber-800 ring-amber-600/20',
}

function createReceiptForm(): ReceiptForm {
  const today = tehranTodayJalali()
  const jy = today.jy + 1
  const jm = today.jm
  const jd = Math.min(today.jd, jalaliMonthLength(jy, jm))
  return {
    productId: '',
    batchNumber: '',
    jy: String(jy),
    jm: String(jm),
    jd: String(jd),
    quantity: '',
    note: '',
  }
}

function receiptYearOptions(): number[] {
  const currentYear = tehranTodayJalali().jy
  return Array.from({ length: 21 }, (_, index) => currentYear + index)
}

function countdownLabel(batch: InventoryBatch): string {
  const days = batch.days_until_expiry
  if (batch.expiry_status === 'expired') {
    const past = Math.abs(days)
    return past === 1 ? 'از دیروز منقضی شده' : `${formatNumber(past)} روز پیش منقضی شده`
  }
  if (days === 0) {
    return 'امروز منقضی می‌شود'
  }
  return `${formatNumber(days)} روز تا انقضا`
}

function focusById(id: string, delay = 0) {
  const focus = () => document.getElementById(id)?.focus()
  if (delay > 0) {
    window.setTimeout(focus, delay)
  } else {
    requestAnimationFrame(focus)
  }
}

function SummaryCard({
  id,
  title,
  value,
  caption,
  icon: Icon,
  tone,
}: {
  id: string
  title: string
  value: string
  caption: string
  icon: LucideIcon
  tone: 'emerald' | 'sky' | 'amber' | 'rose'
}) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-700',
    sky: 'bg-sky-50 text-sky-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
  }

  return (
    <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-500">{title}</p>
          <p
            id={id}
            className="mt-2.5 break-words text-2xl font-extrabold leading-tight text-slate-900"
          >
            {value}
          </p>
        </div>
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
          <Icon size={19} aria-hidden="true" />
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{caption}</p>
    </article>
  )
}

function BatchCard({
  batch,
  panel,
  onOpenAction,
  onPanelQuantity,
  onPanelNote,
  onPanelSubmit,
  onPanelCancel,
}: {
  batch: InventoryBatch
  panel: ActionPanel | null
  onOpenAction: (batch: InventoryBatch, mode: BatchAction) => void
  onPanelQuantity: (batchId: string, value: string) => void
  onPanelNote: (batchId: string, value: string) => void
  onPanelSubmit: (event: FormEvent<HTMLFormElement>, batch: InventoryBatch) => void
  onPanelCancel: () => void
}) {
  const quantityId = `batch-action-${batch.id}-quantity`
  const noteId = `batch-action-${batch.id}-note`
  const panelOpen = panel !== null
  const controlsDisabled = panel?.submitting === true

  const previewQuantity =
    panel && !panel.errors.quantity
      ? panel.mode === 'count'
        ? parseNonNegativeInteger(panel.quantity, maxStockQuantity)
        : parseSignedInteger(panel.quantity, maxStockQuantity)
      : null

  const previewValue =
    previewQuantity?.valid && previewQuantity.value !== null ? previewQuantity.value : null

  const countPreview =
    panel?.mode === 'count' && previewValue !== null
      ? `موجودی پس از ثبت: ${formatNumber(previewValue)} ${batch.product_unit}`
      : null

  const deltaPreview =
    panel?.mode === 'adjustment' && previewValue !== null && previewValue !== 0
      ? `موجودی پس از اصلاح: ${formatNumber(batch.quantity_on_hand + previewValue)} ${batch.product_unit}`
      : null

  const isExpired = batch.expiry_status === 'expired'
  const isNear = batch.expiry_status === 'expiring_soon'

  return (
    <li
      id={`batch-card-${batch.id}`}
      className={`rounded-2xl border p-4 transition-colors sm:p-5 ${batchCardBorderClasses[batch.expiry_status]}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={[
              'grid h-11 w-11 shrink-0 place-items-center rounded-2xl',
              isExpired
                ? 'bg-rose-100 text-rose-700'
                : isNear
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-white text-emerald-700 ring-1 ring-inset ring-emerald-600/10',
            ].join(' ')}
            aria-hidden="true"
          >
            {isExpired ? <AlertTriangle size={20} /> : <Boxes size={20} />}
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="break-words text-sm font-extrabold text-slate-900">
                {batch.product_name}
              </h4>
              {batch.product_is_archived && (
                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                  محصول بایگانی‌شده
                </span>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${expiryBadgeClasses[batch.expiry_status]}`}
              >
                {expiryLabels[batch.expiry_status]}
              </span>
            </div>

            {batch.product_generic_name && (
              <p className="mt-1 break-words text-xs leading-5 text-slate-500">
                ماده مؤثره:{' '}
                <span className="font-semibold text-slate-700">{batch.product_generic_name}</span>
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200/80">
                <span className="shrink-0 text-slate-400">شماره بچ</span>
                <span dir="ltr" className="min-w-0 break-all font-mono">
                  {batch.batch_number}
                </span>
              </span>
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200/80">
                <CalendarDays
                  size={12}
                  className="shrink-0 text-emerald-700/80"
                  aria-hidden="true"
                />
                <span>انقضا:</span>
                <span className="break-words">{formatExpiryJalali(batch.expiry_date)}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            id={`batch-count-${batch.id}`}
            onClick={() => onOpenAction(batch, 'count')}
            disabled={controlsDisabled}
            aria-expanded={panel?.mode === 'count'}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ClipboardCheck size={14} aria-hidden="true" />
            شمارش
          </button>
          <button
            type="button"
            id={`batch-adjust-${batch.id}`}
            onClick={() => onOpenAction(batch, 'adjustment')}
            disabled={controlsDisabled}
            aria-expanded={panel?.mode === 'adjustment'}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 shadow-sm transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Wrench size={14} aria-hidden="true" />
            اصلاح موجودی
          </button>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-4 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            <Boxes size={13} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
            موجودی فعلی
          </dt>
          <dd className="mt-1 break-words text-sm font-extrabold text-slate-900">
            {formatNumber(batch.quantity_on_hand)}{' '}
            <span className="text-xs font-semibold text-slate-500">{batch.product_unit}</span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            <CalendarClock size={13} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
            وضعیت انقضا
          </dt>
          <dd
            className={[
              'mt-1 text-xs font-bold',
              isExpired ? 'text-rose-700' : isNear ? 'text-amber-800' : 'text-emerald-800',
            ].join(' ')}
          >
            {countdownLabel(batch)}
          </dd>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <dt className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            <Clock3 size={13} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
            آخرین تغییر
          </dt>
          <dd className="mt-1 break-words text-[11px] font-semibold leading-5 text-slate-600">
            {formatJalaliDateTime(batch.updated_at)}
          </dd>
        </div>
      </dl>

      {panel && (
        <form
          id={`batch-action-form-${batch.id}`}
          onSubmit={(event) => onPanelSubmit(event, batch)}
          noValidate
          className="mt-4 rounded-2xl border border-emerald-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                {panel.mode === 'count' ? (
                  <ClipboardCheck size={15} aria-hidden="true" />
                ) : (
                  <Wrench size={15} aria-hidden="true" />
                )}
                {panel.mode === 'count' ? 'شمارش فیزیکی این بچ' : 'اصلاح موجودی این بچ'}
              </p>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">
                {panel.mode === 'count'
                  ? 'تعداد واقعی شمرده‌شده را وارد کنید؛ موجودی بچ روی همین عدد تنظیم و در تاریخچه ثبت می‌شود.'
                  : 'برای افزایش عدد مثبت و برای کاهش عدد منفی وارد کنید. دلیل اصلاح الزامی است و در تاریخچه ثبت می‌شود.'}
              </p>
            </div>
            <button
              type="button"
              id={`batch-action-cancel-${batch.id}`}
              onClick={onPanelCancel}
              disabled={controlsDisabled}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X size={13} aria-hidden="true" />
              بستن
            </button>
          </div>

          <div className="mt-3">
            <FormAlert message={panel.errors.form} />
          </div>

          <div className="space-y-3.5">
            <FormField
              id={quantityId}
              label={panel.mode === 'count' ? 'تعداد شمارش‌شده' : 'مقدار اصلاح'}
              error={panel.errors.quantity}
              hint={
                panel.mode === 'count'
                  ? countPreview ??
                    `موجودی ثبت‌شده: ${formatNumber(batch.quantity_on_hand)} ${batch.product_unit}. اگر موجودی صفر است ۰ وارد کنید.`
                  : deltaPreview ??
                    `موجودی فعلی: ${formatNumber(batch.quantity_on_hand)} ${batch.product_unit}. برای کاهش، مثل −۳ (منفی سه) وارد کنید.`
              }
            >
              <input
                id={quantityId}
                name={panel.mode === 'count' ? 'counted_quantity' : 'quantity_delta'}
                type="text"
                inputMode="numeric"
                dir="ltr"
                autoComplete="off"
                maxLength={16}
                placeholder={panel.mode === 'count' ? '۰' : 'مثلاً ۵ یا ۳-'}
                value={panel.quantity}
                onChange={(event) => onPanelQuantity(batch.id, event.target.value)}
                disabled={controlsDisabled}
                aria-invalid={panel.errors.quantity ? true : undefined}
                aria-describedby={
                  panel.errors.quantity
                    ? `${quantityId}-error`
                    : `${quantityId}-hint`
                }
                className={`${inputClass(Boolean(panel.errors.quantity))} text-left`}
              />
            </FormField>

            <FormField
              id={noteId}
              label={panel.mode === 'count' ? 'توضیح (اختیاری)' : 'دلیل اصلاح (الزامی)'}
              error={panel.errors.note}
            >
              <input
                id={noteId}
                name="note"
                type="text"
                autoComplete="off"
                maxLength={500}
                placeholder={
                  panel.mode === 'count'
                    ? 'مثلاً شمارش پایان ماه'
                    : 'مثلاً شکستگی بسته یا اشتباه در شمارش'
                }
                value={panel.note}
                onChange={(event) => onPanelNote(batch.id, event.target.value)}
                disabled={controlsDisabled}
                aria-invalid={panel.errors.note ? true : undefined}
                aria-describedby={panel.errors.note ? `${noteId}-error` : undefined}
                className={inputClass(Boolean(panel.errors.note))}
              />
            </FormField>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              id="batch-action-submit"
              disabled={controlsDisabled}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm shadow-emerald-900/10 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {controlsDisabled ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  در حال ثبت...
                </>
              ) : panel.mode === 'count' ? (
                <>
                  <ClipboardCheck size={15} aria-hidden="true" />
                  ثبت شمارش
                </>
              ) : (
                <>
                  <Wrench size={15} aria-hidden="true" />
                  ثبت اصلاح
                </>
              )}
            </button>
            <button
              type="button"
              id={`batch-action-close-${batch.id}`}
              onClick={onPanelCancel}
              disabled={controlsDisabled}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              انصراف
            </button>
          </div>
        </form>
      )}

      {panelOpen && <span className="sr-only">فرم عملیات موجودی باز است</span>}
    </li>
  )
}

export default function InventoryPage() {
  const { user } = useAuth()
  const canUseInventory =
    user?.role === 'owner' || user?.role === 'manager' || user?.role === 'employee'

  const [reloadRound, setReloadRound] = useState(0)

  // Receipt form state
  const [receiptForm, setReceiptForm] = useState<ReceiptForm>(() => createReceiptForm())
  const [receiptErrors, setReceiptErrors] = useState<ReceiptErrors>({})
  const [receiptSubmitting, setReceiptSubmitting] = useState(false)
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null)
  const [yearOptions] = useState(receiptYearOptions)

  // Active products available for receiving
  const [productsResult, setProductsResult] = useState<{
    round: number
    products: Product[]
    error: string | null
  } | null>(null)

  // Summary state
  const [summaryResult, setSummaryResult] = useState<{
    round: number
    summary: InventorySummary | null
    error: string | null
  } | null>(null)

  // Batch list state
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusTab>('in_stock')
  const batchRequestKey = JSON.stringify([statusFilter, debouncedSearch, reloadRound])
  const [batchResult, setBatchResult] = useState<{
    key: string
    batches: InventoryBatch[]
    error: string | null
  } | null>(null)
  const [listNotice, setListNotice] = useState<string | null>(null)
  const [actionPanel, setActionPanel] = useState<ActionPanel | null>(null)

  // Movement history state
  const [movementFilter, setMovementFilter] = useState<MovementTab>('all')
  const movementRequestKey = JSON.stringify([movementFilter, reloadRound])
  const [movementResult, setMovementResult] = useState<{
    key: string
    movements: StockMovement[]
    error: string | null
  } | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
    }, 300)

    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!canUseInventory) return
    const controller = new AbortController()

    getInventorySummary(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setSummaryResult({ round: reloadRound, summary: data, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setSummaryResult({
          round: reloadRound,
          summary: null,
          error:
            error instanceof ApiError
              ? error.message
              : 'دریافت خلاصه موجودی انجام نشد.',
        })
      })

    return () => controller.abort()
  }, [reloadRound, canUseInventory])

  useEffect(() => {
    if (!canUseInventory) return
    const controller = new AbortController()

    listProducts({ status: 'active' }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setProductsResult({ round: reloadRound, products: data, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setProductsResult({
          round: reloadRound,
          products: [],
          error:
            error instanceof ApiError
              ? error.message
              : 'دریافت فهرست محصولات فعال انجام نشد.',
        })
      })

    return () => controller.abort()
  }, [reloadRound, canUseInventory])

  useEffect(() => {
    if (!canUseInventory) return
    const controller = new AbortController()

    listInventoryBatches(
      {
        search: debouncedSearch || undefined,
        status: statusFilter,
      },
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return
        setBatchResult({ key: batchRequestKey, batches: data, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setBatchResult({
          key: batchRequestKey,
          batches: [],
          error:
            error instanceof ApiError
              ? error.message
              : 'دریافت فهرست بچ‌های موجودی انجام نشد. لطفاً دوباره تلاش کنید.',
        })
      })

    return () => controller.abort()
  }, [batchRequestKey, debouncedSearch, statusFilter, canUseInventory])

  useEffect(() => {
    if (!canUseInventory) return
    const controller = new AbortController()

    listStockMovements(
      {
        movement_type: movementFilter === 'all' ? undefined : movementFilter,
        limit: 50,
      },
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return
        setMovementResult({ key: movementRequestKey, movements: data, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setMovementResult({
          key: movementRequestKey,
          movements: [],
          error:
            error instanceof ApiError
              ? error.message
              : 'دریافت تاریخچه حرکات انبار انجام نشد. لطفاً دوباره تلاش کنید.',
        })
      })

    return () => controller.abort()
  }, [movementRequestKey, movementFilter, canUseInventory])

  if (!user) {
    return null
  }

  if (!canUseInventory) {
    return (
      <WorkspaceShell activePage="inventory">
        <section className="mx-auto max-w-lg rounded-3xl border border-slate-200/80 bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-8">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-700">
            <ShieldCheck size={22} aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-extrabold text-slate-900">
            شما به این بخش دسترسی ندارید.
          </h2>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            موجودی و انبار فقط برای مالک، مدیر و کارمند داروخانه در دسترس است.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            بازگشت به داشبورد
          </Link>
        </section>
      </WorkspaceShell>
    )
  }

  // Derived loading / error states
  const batchLoading = batchResult?.key !== batchRequestKey
  const batchError = batchLoading ? null : (batchResult?.error ?? null)
  const batches = batchLoading || !batchResult ? [] : batchResult.batches

  const movementLoading = movementResult?.key !== movementRequestKey
  const movementError = movementLoading ? null : (movementResult?.error ?? null)
  const movements = movementLoading || !movementResult ? [] : movementResult.movements

  const summaryLoading = summaryResult?.round !== reloadRound
  const summary = summaryLoading ? null : (summaryResult?.summary ?? null)
  const summaryError = summaryLoading ? null : (summaryResult?.error ?? null)

  const productsLoading = productsResult?.round !== reloadRound
  const products = productsLoading ? [] : (productsResult?.products ?? [])
  const productsError = productsLoading ? null : (productsResult?.error ?? null)

  const monthLength = jalaliMonthLength(Number(receiptForm.jy), Number(receiptForm.jm))
  const dayOptions = Array.from({ length: monthLength }, (_, index) => index + 1)
  const expiryIso = jalaliDateToIso(
    Number(receiptForm.jy),
    Number(receiptForm.jm),
    Number(receiptForm.jd),
  )
  const expiryIsPast =
    expiryIso !== null &&
    isJalaliDateBeforeToday(
      Number(receiptForm.jy),
      Number(receiptForm.jm),
      Number(receiptForm.jd),
    )
  const expiryHint =
    expiryIso === null
      ? 'تاریخ انتخاب‌شده معتبر نیست.'
      : expiryIsPast
        ? 'این تاریخ پیش از امروز است؛ تاریخ انقضای بچ جدید نمی‌تواند گذشته باشد.'
        : `تاریخ انقضا: ${formatExpiryJalali(expiryIso)}`

  const receiptBusy = receiptSubmitting
  const receiptDisabled = receiptBusy || productsLoading || Boolean(productsError) || products.length === 0

  function handleRefresh() {
    setListNotice(null)
    setReloadRound((round) => round + 1)
  }

  function updateReceiptField(field: 'productId' | 'batchNumber' | 'quantity' | 'note', value: string) {
    setReceiptForm((current) => ({ ...current, [field]: value }))
    setReceiptNotice(null)
    setReceiptErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
  }

  function updateExpiry(part: 'jy' | 'jm' | 'jd', value: string) {
    setReceiptForm((current) => {
      const jy = part === 'jy' ? Number(value) : Number(current.jy)
      const jm = part === 'jm' ? Number(value) : Number(current.jm)
      const requestedDay = part === 'jd' ? Number(value) : Number(current.jd)
      const jd = Math.min(requestedDay, jalaliMonthLength(jy, jm))
      return { ...current, jy: String(jy), jm: String(jm), jd: String(jd) }
    })
    setReceiptNotice(null)
    setReceiptErrors((current) => ({ ...current, expiry: undefined, form: undefined }))
  }

  function handleStatusChange(nextStatus: StatusTab) {
    setStatusFilter(nextStatus)
    setListNotice(null)
    setActionPanel(null)
  }

  function handleMovementChange(nextFilter: MovementTab) {
    setMovementFilter(nextFilter)
  }

  function handleClearSearch() {
    setSearch('')
    setDebouncedSearch('')
    focusById('inventory-search')
  }

  function focusReceipt() {
    document
      .getElementById('receipt-form-card')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => {
      const targetId =
        products.length === 0 || !receiptForm.productId ? 'receipt-product' : 'receipt-batch'
      document.getElementById(targetId)?.focus({ preventScroll: true })
    }, 250)
  }

  async function handleReceiptSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const errors: ReceiptErrors = {}
    const batchNumber = receiptForm.batchNumber.trim()
    const note = receiptForm.note.trim()
    const jy = Number(receiptForm.jy)
    const jm = Number(receiptForm.jm)
    const jd = Number(receiptForm.jd)
    const iso = jalaliDateToIso(jy, jm, jd)
    const quantityResult = parseNonNegativeInteger(receiptForm.quantity, maxStockQuantity)

    if (!receiptForm.productId) {
      errors.productId = 'محصول را انتخاب کنید.'
    }
    if (!batchNumber) {
      errors.batchNumber = 'شماره بچ را وارد کنید.'
    } else if (batchNumber.length > 100) {
      errors.batchNumber = 'شماره بچ حداکثر ۱۰۰ نویسه است.'
    }
    if (iso === null) {
      errors.expiry = 'تاریخ انقضا را به‌درستی انتخاب کنید.'
    } else if (isJalaliDateBeforeToday(jy, jm, jd)) {
      errors.expiry = 'تاریخ انقضای بچ نمی‌تواند پیش از امروز باشد.'
    }
    if (!quantityResult.valid || quantityResult.value === null || quantityResult.value < 1) {
      errors.quantity = `مقدار دریافت باید عدد صحیح بین ۱ تا ${formatNumber(maxStockQuantity)} باشد.`
    }
    if (note.length > 500) {
      errors.note = 'توضیح حداکثر ۵۰۰ نویسه است.'
    }

    if (
      errors.productId ||
      errors.batchNumber ||
      errors.expiry ||
      errors.quantity ||
      errors.note ||
      iso === null ||
      !quantityResult.valid ||
      quantityResult.value === null
    ) {
      setReceiptErrors(errors)
      setReceiptNotice(null)
      setListNotice(null)
      if (errors.productId) focusById('receipt-product')
      else if (errors.batchNumber) focusById('receipt-batch')
      else if (errors.expiry) focusById('receipt-expiry-day')
      else if (errors.quantity) focusById('receipt-quantity')
      else if (errors.note) focusById('receipt-note')
      return
    }

    setReceiptSubmitting(true)
    setReceiptErrors({})
    setReceiptNotice(null)
    setListNotice(null)

    try {
      const operation = await receiveStock({
        product_id: receiptForm.productId,
        batch_number: batchNumber,
        expiry_date: iso,
        quantity: quantityResult.value,
        note: note || null,
      })
      const { batch, movement } = operation
      setReceiptForm(createReceiptForm())
      setReceiptNotice(
        `دریافت ${formatNumber(movement.quantity_delta)} ${batch.product_unit} از «${batch.product_name}» در بچ «${batch.batch_number}» ثبت شد. موجودی این بچ اکنون ${formatNumber(batch.quantity_on_hand)} ${batch.product_unit} است.`,
      )
      if (
        statusFilter !== 'in_stock' ||
        search.trim() ||
        debouncedSearch ||
        movementFilter !== 'all'
      ) {
        setStatusFilter('in_stock')
        setSearch('')
        setDebouncedSearch('')
        setMovementFilter('all')
      }
      setActionPanel(null)
      setReloadRound((round) => round + 1)
    } catch (error) {
      setReceiptErrors({
        form:
          error instanceof ApiError
            ? error.message
            : 'ثبت دریافت انجام نشد. لطفاً دوباره تلاش کنید.',
      })
    } finally {
      setReceiptSubmitting(false)
    }
  }

  function handleOpenAction(batch: InventoryBatch, mode: BatchAction) {
    setListNotice(null)
    setReceiptNotice(null)
    if (actionPanel?.batchId === batch.id && actionPanel.mode === mode) {
      setActionPanel(null)
      return
    }
    setActionPanel({
      batchId: batch.id,
      mode,
      quantity: mode === 'count' ? toPersianDigits(batch.quantity_on_hand) : '',
      note: '',
      errors: {},
      submitting: false,
    })
    focusById(`batch-action-${batch.id}-quantity`, 70)
  }

  function handlePanelQuantity(batchId: string, value: string) {
    setActionPanel((current) => {
      if (!current || current.batchId !== batchId) return current
      return {
        ...current,
        quantity: value,
        errors: { ...current.errors, quantity: undefined, form: undefined },
      }
    })
  }

  function handlePanelNote(batchId: string, value: string) {
    setActionPanel((current) => {
      if (!current || current.batchId !== batchId) return current
      return {
        ...current,
        note: value,
        errors: { ...current.errors, note: undefined, form: undefined },
      }
    })
  }

  async function handlePanelSubmit(event: FormEvent<HTMLFormElement>, batch: InventoryBatch) {
    event.preventDefault()
    if (!actionPanel || actionPanel.batchId !== batch.id) return

    const mode = actionPanel.mode
    const note = actionPanel.note.trim()
    const errors: ActionErrors = {}
    let quantityValue: number | null = null

    if (mode === 'count') {
      const parsed = parseNonNegativeInteger(actionPanel.quantity, maxStockQuantity)
      if (!parsed.valid || parsed.value === null) {
        errors.quantity = `تعداد شمارش‌شده باید عدد صحیح بین ۰ تا ${formatNumber(maxStockQuantity)} باشد.`
      } else {
        quantityValue = parsed.value
      }
      if (note.length > 500) {
        errors.note = 'توضیح حداکثر ۵۰۰ نویسه است.'
      }
    } else {
      const parsed = parseSignedInteger(actionPanel.quantity, maxStockQuantity)
      if (!parsed.valid || parsed.value === 0) {
        errors.quantity =
          'مقدار اصلاح باید عدد صحیح غیرصفر باشد؛ مثلاً ۵ برای افزایش یا ۳- برای کاهش.'
      } else {
        const after = batch.quantity_on_hand + parsed.value
        if (after < 0) {
          errors.quantity = 'موجودی این بچ برای این مقدار کاهش کافی نیست.'
        } else if (after > maxStockQuantity) {
          errors.quantity = `حداکثر موجودی هر بچ ${formatNumber(maxStockQuantity)} واحد است.`
        } else {
          quantityValue = parsed.value
        }
      }
      if (note.length < 2) {
        errors.note = 'دلیل اصلاح را وارد کنید (حداقل ۲ نویسه).'
      } else if (note.length > 500) {
        errors.note = 'دلیل اصلاح حداکثر ۵۰۰ نویسه است.'
      }
    }

    if (errors.quantity || errors.note || quantityValue === null) {
      setActionPanel((current) =>
        current && current.batchId === batch.id ? { ...current, errors } : current,
      )
      if (errors.quantity) focusById(`batch-action-${batch.id}-quantity`)
      else if (errors.note) focusById(`batch-action-${batch.id}-note`)
      return
    }

    setActionPanel((current) =>
      current && current.batchId === batch.id
        ? { ...current, errors: {}, submitting: true }
        : current,
    )

    try {
      const operation =
        mode === 'count'
          ? await countInventoryBatch(batch.id, {
              counted_quantity: quantityValue,
              note: note || null,
            })
          : await adjustInventoryBatch(batch.id, {
              quantity_delta: quantityValue,
              note,
            })
      const updated = operation.batch
      setActionPanel(null)
      setListNotice(
        mode === 'count'
          ? `شمارش بچ «${updated.batch_number}» ثبت شد؛ موجودی فعلی ${formatNumber(updated.quantity_on_hand)} ${updated.product_unit} است.`
          : `اصلاح موجودی بچ «${updated.batch_number}» ثبت شد؛ موجودی فعلی ${formatNumber(updated.quantity_on_hand)} ${updated.product_unit} است.`,
      )
      setReceiptNotice(null)
      setReloadRound((round) => round + 1)
    } catch (error) {
      setActionPanel((current) =>
        current && current.batchId === batch.id
          ? {
              ...current,
              submitting: false,
              errors: {
                form:
                  error instanceof ApiError
                    ? error.message
                    : 'ثبت عملیات موجودی انجام نشد. لطفاً دوباره تلاش کنید.',
              },
            }
          : current,
      )
    }
  }

  const roleLabel = roleLabels[user.role]
  const batchCountLabel = batchLoading
    ? 'در حال دریافت بچ‌ها...'
    : batchError
      ? 'دریافت فهرست بچ‌ها انجام نشد'
      : `${formatNumber(batches.length)} بچ${debouncedSearch ? ' در نتیجه جستجو' : ''}`

  const summaryCaption = (readyCaption: string) =>
    summaryLoading
      ? 'در حال محاسبه خلاصه موجودی...'
      : summaryError
        ? 'دریافت خلاصه موجودی انجام نشد؛ دوباره به‌روزرسانی کنید.'
        : readyCaption

  return (
    <WorkspaceShell activePage="inventory">
      <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <Boxes size={13} aria-hidden="true" />
            انبار و موجودی
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            موجودی و انبار
          </h2>
          <p className="mt-2 text-sm leading-7 text-slate-500">
            دریافت دارو را با شماره بچ و تاریخ انقضای شمسی ثبت کنید، موجودی هر بچ را
            شمارش یا با دلیل اصلاح کنید. همه تغییرات با نام کاربر در تاریخچه حرکات
            نگهداری می‌شوند و قابل ویرایش یا حذف نیستند.
          </p>
        </div>

        <button
          type="button"
          id="inventory-receipt-focus"
          onClick={focusReceipt}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-lg shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 lg:self-auto"
        >
          <PackagePlus size={17} aria-hidden="true" />
          ثبت دریافت جدید
        </button>
      </section>

      <section
        className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="خلاصه موجودی انبار"
      >
        <SummaryCard
          id="summary-in-stock"
          title="بچ‌های دارای موجودی"
          value={summary ? formatNumber(summary.in_stock_batches) : '—'}
          caption={summaryCaption(
            summary && summary.expired_batches > 0
              ? `${formatNumber(summary.expired_batches)} بچ منقضی نیز هنوز موجودی دارد.`
              : 'هیچ بچ منقضی با موجودی ثبت نشده است.',
          )}
          icon={Boxes}
          tone="emerald"
        />
        <SummaryCard
          id="summary-inventory-value"
          title="ارزش موجودی"
          value={summary ? `${formatIrrAsToman(summary.inventory_value_irr)} تومان` : '—'}
          caption={summaryCaption(
            summary && summary.unpriced_batches > 0
              ? `${formatNumber(summary.unpriced_batches)} بچ بدون قیمت خرید است؛ ارزش آن‌ها محاسبه نشده.`
              : 'بر اساس قیمت خرید محصول و موجودی بچ‌های دارای کالا.',
          )}
          icon={Wallet}
          tone="sky"
        />
        <SummaryCard
          id="summary-low-stock"
          title="هشدار کمبود موجودی"
          value={summary ? formatNumber(summary.low_stock_products) : '—'}
          caption={summaryCaption(
            'محصولات فعال با موجودی قابل فروش کمتر از نقطه سفارش؛ موجودی منقضی قابل فروش نیست.',
          )}
          icon={AlertTriangle}
          tone="amber"
        />
        <SummaryCard
          id="summary-near-expiry"
          title="بچ‌های نزدیک انقضا"
          value={summary ? formatNumber(summary.near_expiry_batches) : '—'}
          caption={summaryCaption(
            summary
              ? `بچ‌های دارای موجودی با انقضای تا ${formatNumber(summary.near_expiry_days)} روز آینده.`
              : 'بچ‌های دارای موجودی نزدیک به تاریخ انقضا.',
          )}
          icon={CalendarClock}
          tone="rose"
        />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Receipt form */}
        <section
          id="receipt-form-card"
          aria-labelledby="receipt-form-title"
          className="order-1 min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:order-2"
        >
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
              <PackagePlus size={20} aria-hidden="true" />
            </span>
            <div>
              <h3 id="receipt-form-title" className="text-base font-extrabold text-slate-900">
                ثبت دریافت به انبار
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                داروی دریافتی را با شماره بچ و تاریخ انقضا ثبت کنید. اگر همان محصول با همین
                شماره بچ و تاریخ انقضا قبلاً ثبت شده باشد، مقدار جدید به همان بچ اضافه می‌شود.
              </p>
            </div>
          </div>

          <div className="mt-5">
            <FormNotice message={receiptNotice} />
            <FormAlert message={receiptErrors.form} />
          </div>

          <form onSubmit={handleReceiptSubmit} noValidate className="space-y-4">
            <FormField
              id="receipt-product"
              label="محصول"
              error={receiptErrors.productId}
              hint={
                productsError
                  ? undefined
                  : !productsLoading && products.length === 0
                    ? 'هیچ محصول فعالی در کاتالوگ نیست؛ ابتدا از بخش محصولات یک دارو اضافه کنید.'
                    : 'فقط محصولات فعال قابل دریافت هستند؛ برای محصول بایگانی‌شده دریافت جدید ممکن نیست.'
              }
            >
              <select
                id="receipt-product"
                name="product_id"
                value={receiptForm.productId}
                onChange={(event) => updateReceiptField('productId', event.target.value)}
                disabled={receiptBusy || productsLoading || Boolean(productsError) || products.length === 0}
                aria-invalid={receiptErrors.productId ? true : undefined}
                aria-describedby={
                  receiptErrors.productId ? 'receipt-product-error' : 'receipt-product-hint'
                }
                className={inputClass(Boolean(receiptErrors.productId))}
              >
                <option value="">
                  {productsLoading ? 'در حال دریافت محصولات...' : 'انتخاب محصول...'}
                </option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.unit})
                  </option>
                ))}
              </select>
            </FormField>

            {productsError && (
              <div
                role="alert"
                className="flex flex-col items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="flex items-start gap-2">
                  <AlertTriangle size={15} className="mt-1 shrink-0" aria-hidden="true" />
                  <span>{productsError}</span>
                </span>
                <button
                  type="button"
                  id="receipt-products-retry"
                  onClick={handleRefresh}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  تلاش دوباره
                </button>
              </div>
            )}

            <FormField
              id="receipt-batch"
              label="شماره بچ"
              error={receiptErrors.batchNumber}
              hint="شماره بچ را از روی بسته‌بندی وارد کنید؛ حداکثر ۱۰۰ نویسه."
            >
              <input
                id="receipt-batch"
                name="batch_number"
                type="text"
                autoComplete="off"
                maxLength={100}
                placeholder="مثلاً LOT-1405-A"
                value={receiptForm.batchNumber}
                onChange={(event) => updateReceiptField('batchNumber', event.target.value)}
                disabled={receiptBusy}
                aria-invalid={receiptErrors.batchNumber ? true : undefined}
                aria-describedby={
                  receiptErrors.batchNumber ? 'receipt-batch-error' : 'receipt-batch-hint'
                }
                className={inputClass(Boolean(receiptErrors.batchNumber))}
              />
            </FormField>

            <FormField
              id="receipt-expiry-day"
              label="تاریخ انقضا (شمسی)"
              error={receiptErrors.expiry}
              hint={expiryHint}
            >
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="receipt-expiry-day"
                    className="mb-1 block text-[11px] font-bold text-slate-500"
                  >
                    روز
                  </label>
                  <select
                    id="receipt-expiry-day"
                    name="expiry_day"
                    value={receiptForm.jd}
                    onChange={(event) => updateExpiry('jd', event.target.value)}
                    disabled={receiptBusy}
                    aria-invalid={receiptErrors.expiry ? true : undefined}
                    aria-describedby={
                      receiptErrors.expiry ? 'receipt-expiry-day-error' : 'receipt-expiry-day-hint'
                    }
                    className={inputClass(Boolean(receiptErrors.expiry))}
                  >
                    {dayOptions.map((day) => (
                      <option key={day} value={String(day)}>
                        {toPersianDigits(day)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="receipt-expiry-month"
                    className="mb-1 block text-[11px] font-bold text-slate-500"
                  >
                    ماه
                  </label>
                  <select
                    id="receipt-expiry-month"
                    name="expiry_month"
                    value={receiptForm.jm}
                    onChange={(event) => updateExpiry('jm', event.target.value)}
                    disabled={receiptBusy}
                    aria-invalid={receiptErrors.expiry ? true : undefined}
                    aria-describedby={
                      receiptErrors.expiry ? 'receipt-expiry-day-error' : 'receipt-expiry-day-hint'
                    }
                    className={inputClass(Boolean(receiptErrors.expiry))}
                  >
                    {jalaliMonths.map((month, index) => (
                      <option key={month} value={String(index + 1)}>
                        {month}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="receipt-expiry-year"
                    className="mb-1 block text-[11px] font-bold text-slate-500"
                  >
                    سال
                  </label>
                  <select
                    id="receipt-expiry-year"
                    name="expiry_year"
                    value={receiptForm.jy}
                    onChange={(event) => updateExpiry('jy', event.target.value)}
                    disabled={receiptBusy}
                    aria-invalid={receiptErrors.expiry ? true : undefined}
                    aria-describedby={
                      receiptErrors.expiry ? 'receipt-expiry-day-error' : 'receipt-expiry-day-hint'
                    }
                    className={inputClass(Boolean(receiptErrors.expiry))}
                  >
                    {yearOptions.map((year) => (
                      <option key={year} value={String(year)}>
                        {toPersianDigits(year)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </FormField>

            <FormField
              id="receipt-quantity"
              label="مقدار دریافتی"
              error={receiptErrors.quantity}
              hint={`عدد صحیح بین ۱ تا ${formatNumber(maxStockQuantity)}؛ بر حسب واحد محصول.`}
            >
              <input
                id="receipt-quantity"
                name="quantity"
                type="text"
                inputMode="numeric"
                dir="ltr"
                autoComplete="off"
                maxLength={16}
                placeholder="مثلاً ۲۰"
                value={receiptForm.quantity}
                onChange={(event) => updateReceiptField('quantity', event.target.value)}
                disabled={receiptBusy}
                aria-invalid={receiptErrors.quantity ? true : undefined}
                aria-describedby={
                  receiptErrors.quantity ? 'receipt-quantity-error' : 'receipt-quantity-hint'
                }
                className={`${inputClass(Boolean(receiptErrors.quantity))} text-left`}
              />
            </FormField>

            <FormField id="receipt-note" label="توضیح (اختیاری)" error={receiptErrors.note}>
              <textarea
                id="receipt-note"
                name="note"
                rows={2}
                maxLength={500}
                placeholder="مثلاً شماره فاکتور یا نام تأمین‌کننده"
                value={receiptForm.note}
                onChange={(event) => updateReceiptField('note', event.target.value)}
                disabled={receiptBusy}
                aria-invalid={receiptErrors.note ? true : undefined}
                aria-describedby={receiptErrors.note ? 'receipt-note-error' : undefined}
                className={textareaClass(Boolean(receiptErrors.note))}
              />
            </FormField>

            <button
              type="submit"
              id="receipt-submit"
              disabled={receiptDisabled}
              className={primaryButtonClass}
            >
              {receiptBusy ? (
                <>
                  <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                  در حال ثبت دریافت...
                </>
              ) : (
                <>
                  <PackagePlus size={18} aria-hidden="true" />
                  ثبت دریافت در انبار
                </>
              )}
            </button>

            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] leading-5 text-slate-500 ring-1 ring-inset ring-slate-200/70">
              تاریخ انقضا به تاریخ شمسی ثبت می‌شود. بچ‌های منقضی همچنان در فهرست «منقضی»
              می‌مانند تا موجودی آن‌ها با شمارش یا اصلاح کسر شود.
            </p>
          </form>
        </section>

        <div className="order-2 min-w-0 space-y-6 xl:order-1">
          {/* Batches list */}
          <section
            aria-labelledby="batch-list-title"
            className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 id="batch-list-title" className="text-base font-extrabold text-slate-900">
                  بچ‌های موجودی
                </h3>
                <p
                  id="batches-result-count"
                  aria-live="polite"
                  className="mt-1 text-xs leading-5 text-slate-500"
                >
                  {batchCountLabel}
                </p>
              </div>
              <button
                type="button"
                id="inventory-refresh"
                onClick={handleRefresh}
                disabled={batchLoading || receiptBusy}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  size={14}
                  className={batchLoading ? 'animate-spin' : ''}
                  aria-hidden="true"
                />
                به‌روزرسانی
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <div>
                <label
                  htmlFor="inventory-search"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  جستجو در بچ‌ها
                </label>
                <div className="relative">
                  <Search
                    size={17}
                    className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="inventory-search"
                    name="inventory_search"
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    maxLength={100}
                    placeholder="نام دارو، ماده مؤثره، بارکد، شماره بچ یا قفسه..."
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        setDebouncedSearch(search.trim())
                      }
                    }}
                    aria-describedby="inventory-search-hint"
                    className={`${inputClass(false)} ${search.trim() ? 'pl-11' : ''} pr-10`}
                  />
                  {search.trim() && (
                    <button
                      type="button"
                      id="inventory-search-clear"
                      onClick={handleClearSearch}
                      aria-label="پاک کردن جستجو"
                      className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p id="inventory-search-hint" className="mt-1.5 text-[11px] leading-5 text-slate-500">
                  جستجو در نام دارو، ماده مؤثره، بارکد، شماره بچ و مکان قفسه انجام می‌شود؛
                  اعداد فارسی و انگلیسی هر دو پذیرفته می‌شوند.
                </p>
              </div>

              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="فیلتر وضعیت بچ‌ها"
              >
                {batchTabs.map((tab) => {
                  const active = statusFilter === tab.value
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      id={`inventory-tab-${tab.value}`}
                      onClick={() => handleStatusChange(tab.value)}
                      aria-pressed={active}
                      className={[
                        'inline-flex h-9 items-center justify-center rounded-xl px-3.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
                        active
                          ? 'bg-emerald-700 text-white shadow-sm shadow-emerald-900/10'
                          : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800',
                      ].join(' ')}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-4">
              <FormNotice message={listNotice} />
            </div>

            {batchLoading ? (
              <div
                role="status"
                className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-50 px-4 py-12 text-center ring-1 ring-inset ring-slate-200/70"
              >
                <LoaderCircle size={26} className="animate-spin text-emerald-700" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-700">در حال دریافت بچ‌های موجودی...</p>
                <p className="text-xs leading-5 text-slate-500">
                  فهرست {batchStatusLabels[statusFilter]} بارگذاری می‌شود.
                </p>
              </div>
            ) : batchError ? (
              <div
                role="alert"
                className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="flex items-start gap-2">
                  <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
                  <span>{batchError}</span>
                </span>
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  تلاش دوباره
                </button>
              </div>
            ) : batches.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 px-4 py-10 text-center ring-1 ring-inset ring-slate-200/70">
                {debouncedSearch ? (
                  <Search size={26} className="mx-auto text-slate-400" aria-hidden="true" />
                ) : statusFilter === 'expired' ? (
                  <CheckCircle2 size={26} className="mx-auto text-slate-400" aria-hidden="true" />
                ) : (
                  <Boxes size={26} className="mx-auto text-slate-400" aria-hidden="true" />
                )}
                <p className="mt-3 text-sm font-bold text-slate-700">
                  {debouncedSearch
                    ? 'بچی با این جستجو پیدا نشد'
                    : statusFilter === 'expired'
                      ? 'بچ منقضی‌ای با موجودی وجود ندارد'
                      : statusFilter === 'expiring_soon'
                        ? 'بچی نزدیک انقضا وجود ندارد'
                        : statusFilter === 'in_stock'
                          ? 'هنوز بچی با موجودی ثبت نشده است'
                          : 'هنوز بچی در انبار ثبت نشده است'}
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">
                  {debouncedSearch
                    ? `برای «${debouncedSearch}» در ${batchStatusLabels[statusFilter]} نتیجه‌ای یافت نشد. عبارت دیگری را امتحان کنید یا جستجو را پاک کنید.`
                    : statusFilter === 'expired'
                      ? 'بچ‌هایی که تاریخ انقضای آن‌ها گذشته و هنوز موجودی دارند در این بخش نمایش داده می‌شوند.'
                      : statusFilter === 'expiring_soon'
                        ? 'بچ‌های دارای موجودی که تا ۹۰ روز آینده منقضی می‌شوند در این بخش هشدار داده می‌شوند.'
                        : 'دریافت جدید را از فرم ثبت دریافت ثبت کنید تا بچ با شماره، تاریخ انقضا و مقدار موجودی در این فهرست نمایش داده شود.'}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {debouncedSearch ? (
                    <button
                      type="button"
                      id="inventory-empty-clear-search"
                      onClick={handleClearSearch}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                    >
                      <X size={14} aria-hidden="true" />
                      پاک کردن جستجو
                    </button>
                  ) : statusFilter !== 'in_stock' ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange('in_stock')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                    >
                      <Boxes size={14} aria-hidden="true" />
                      نمایش بچ‌های دارای موجودی
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={focusReceipt}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                    >
                      <PackagePlus size={14} aria-hidden="true" />
                      ثبت اولین دریافت
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ul id="batches-list" aria-label="فهرست بچ‌های موجودی" className="mt-4 space-y-3">
                {batches.map((batch) => (
                  <BatchCard
                    key={batch.id}
                    batch={batch}
                    panel={actionPanel?.batchId === batch.id ? actionPanel : null}
                    onOpenAction={handleOpenAction}
                    onPanelQuantity={handlePanelQuantity}
                    onPanelNote={handlePanelNote}
                    onPanelSubmit={handlePanelSubmit}
                    onPanelCancel={() => setActionPanel(null)}
                  />
                ))}
              </ul>
            )}

            <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
              <p className="text-xs leading-6 text-slate-600">
                نقش شما «{roleLabel}» است و می‌توانید دریافت، شمارش و اصلاح موجودی را انجام
                دهید. هر عملیات با نام شما در تاریخچه حرکات ثبت می‌شود و رکوردها حذف یا ویرایش
                نمی‌شوند.
              </p>
            </div>
          </section>

          {/* Movement history */}
          <section
            aria-labelledby="movement-history-title"
            className="min-w-0 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-700">
                  <History size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3 id="movement-history-title" className="text-base font-extrabold text-slate-900">
                    تاریخچه حرکات انبار
                  </h3>
                  <p aria-live="polite" className="mt-1 text-xs leading-5 text-slate-500">
                    {movementLoading
                      ? 'در حال دریافت تاریخچه...'
                      : movementError
                        ? 'دریافت تاریخچه انجام نشد'
                        : `${formatNumber(movements.length)} حرکت ثبت‌شده (جدیدترین در بالا)`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="movements-refresh"
                onClick={handleRefresh}
                disabled={movementLoading || receiptBusy}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  size={14}
                  className={movementLoading ? 'animate-spin' : ''}
                  aria-hidden="true"
                />
                به‌روزرسانی
              </button>
            </div>

            <div
              className="mt-4 flex flex-wrap items-center gap-2"
              role="group"
              aria-label="فیلتر نوع حرکت انبار"
            >
              {movementTabs.map((tab) => {
                const active = movementFilter === tab.value
                return (
                  <button
                    key={tab.value}
                    type="button"
                    id={`movement-tab-${tab.value}`}
                    onClick={() => handleMovementChange(tab.value)}
                    aria-pressed={active}
                    className={[
                      'inline-flex h-9 items-center justify-center rounded-xl px-3.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
                      active
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    ].join(' ')}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>

            <div className="mt-4">
              {movementLoading ? (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2.5 rounded-2xl bg-slate-50 px-4 py-8 text-xs font-bold text-slate-600 ring-1 ring-inset ring-slate-200/70"
                >
                  <LoaderCircle size={18} className="animate-spin text-emerald-700" aria-hidden="true" />
                  در حال دریافت حرکات انبار...
                </div>
              ) : movementError ? (
                <div
                  role="alert"
                  className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="flex items-start gap-2">
                    <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
                    <span>{movementError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    تلاش دوباره
                  </button>
                </div>
              ) : movements.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 px-4 py-8 text-center ring-1 ring-inset ring-slate-200/70">
                  <History size={24} className="mx-auto text-slate-400" aria-hidden="true" />
                  <p className="mt-2.5 text-sm font-bold text-slate-700">
                    {movementFilter === 'all'
                      ? 'هنوز حرکتی در انبار ثبت نشده است'
                      : `حرکتی از نوع «${movementTabs.find((tab) => tab.value === movementFilter)?.label ?? ''}» ثبت نشده است`}
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">
                    هر دریافت، شمارش و اصلاح موجودی به‌صورت خودکار با نام کاربر، مقدار تغییر و
                    موجودی پس از آن در این تاریخچه ثبت می‌شود.
                  </p>
                </div>
              ) : (
                <ul id="movements-list" aria-label="فهرست حرکات انبار" className="space-y-2.5">
                  {movements.map((movement) => {
                    const Icon = movementIcons[movement.movement_type]
                    const positive = movement.quantity_delta > 0
                    return (
                      <li
                        key={movement.id}
                        id={`movement-row-${movement.id}`}
                        className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:p-4"
                      >
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span
                              className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset ${movementBadgeClasses[movement.movement_type]}`}
                              aria-hidden="true"
                            >
                              <Icon size={17} />
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${movementBadgeClasses[movement.movement_type]}`}
                                >
                                  {movementLabels[movement.movement_type]}
                                </span>
                                <p className="break-words text-sm font-extrabold text-slate-900">
                                  {movement.product_name}
                                </p>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-5 text-slate-500">
                                <span className="inline-flex min-w-0 items-center gap-1">
                                  بچ:{' '}
                                  <span dir="ltr" className="break-all font-mono font-semibold text-slate-700">
                                    {movement.batch_number}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <CalendarDays size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
                                  انقضا: {formatExpiryJalali(movement.expiry_date)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0.5">
                            <span
                              id={`movement-delta-${movement.id}`}
                              className={[
                                'text-base font-extrabold tabular-nums',
                                positive
                                  ? 'text-emerald-700'
                                  : movement.quantity_delta < 0
                                    ? 'text-rose-700'
                                    : 'text-slate-600',
                              ].join(' ')}
                            >
                              {formatSignedNumber(movement.quantity_delta)}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              موجودی پس از آن: {formatNumber(movement.quantity_after)}{' '}
                              {movement.product_unit}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-200/70 pt-2.5 text-[11px] leading-5 text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <UserRound size={12} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
                            <span className="font-semibold text-slate-700">{movement.performed_by_name}</span>
                            <span>({roleLabels[movement.performed_by_role]})</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Clock3 size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
                            {formatJalaliDateTime(movement.created_at)}
                          </span>
                          {movement.note && (
                            <span className="inline-flex min-w-0 items-start gap-1.5">
                              <span className="shrink-0 text-slate-400">یادداشت:</span>
                              <span className="break-words text-slate-700">{movement.note}</span>
                            </span>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
              <Archive size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
              <p className="text-xs leading-6 text-slate-600">
                تاریخچه حرکات فقط افزودنی است؛ رکوردهای دریافت، شمارش و اصلاح برای حسابرسی
                نگهداری می‌شوند و امکان ویرایش یا حذف آن‌ها وجود ندارد. تاریخچه ۵۰ حرکت آخر را
                نمایش می‌دهد.
              </p>
            </div>
          </section>
        </div>
      </div>
    </WorkspaceShell>
  )
}
