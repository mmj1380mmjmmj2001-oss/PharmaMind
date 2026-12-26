import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Barcode,
  Building2,
  CalendarDays,
  CheckCircle2,
  Coins,
  Layers,
  LoaderCircle,
  MapPin,
  Package,
  PackagePlus,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { useAuth } from '../auth/useAuth'
import FormAlert from '../components/FormAlert'
import FormField from '../components/FormField'
import FormNotice from '../components/FormNotice'
import WorkspaceShell from '../components/WorkspaceShell'
import {
  ApiError,
  createProduct,
  listProducts,
  updateProduct,
} from '../lib/api'
import type {
  Product,
  ProductCreatePayload,
  ProductStatusFilter,
} from '../lib/api'
import {
  formatIrrAsToman,
  formatIrrToTomanInput,
  formatJalaliDate,
  formatNumber,
  parseBarcodeInput,
  parseNonNegativeInteger,
  parseTomanToIrr,
  reorderPointMaximum,
  toPersianDigits,
} from '../lib/format'
import { roleLabels } from '../lib/labels'
import { inputClass, primaryButtonClass } from '../lib/styles'

type ProductForm = {
  name: string
  genericName: string
  barcode: string
  category: string
  company: string
  packaging: string
  unit: string
  shelfLocation: string
  purchasePrice: string
  sellingPrice: string
  reorderPoint: string
}

type FieldName = keyof ProductForm
type FormErrors = Partial<Record<FieldName | 'form', string>>
type StatusTab = ProductStatusFilter | 'all'
type ArchiveAction = 'archive' | 'restore'

const emptyProductForm: ProductForm = {
  name: '',
  genericName: '',
  barcode: '',
  category: '',
  company: '',
  packaging: '',
  unit: 'عدد',
  shelfLocation: '',
  purchasePrice: '',
  sellingPrice: '',
  reorderPoint: '۰',
}

const fieldOrder: FieldName[] = [
  'name',
  'barcode',
  'unit',
  'purchasePrice',
  'sellingPrice',
  'reorderPoint',
  'genericName',
  'category',
  'company',
  'packaging',
  'shelfLocation',
]

const fieldElementIds: Record<FieldName, string> = {
  name: 'product-name',
  genericName: 'product-generic-name',
  barcode: 'product-barcode',
  category: 'product-category',
  company: 'product-company',
  packaging: 'product-packaging',
  unit: 'product-unit',
  shelfLocation: 'product-shelf-location',
  purchasePrice: 'product-purchase-price',
  sellingPrice: 'product-selling-price',
  reorderPoint: 'product-reorder-point',
}

const statusTabs: Array<{ value: StatusTab; label: string }> = [
  { value: 'active', label: 'فعال' },
  { value: 'archived', label: 'بایگانی‌شده' },
  { value: 'all', label: 'همه' },
]

const statusLabels: Record<StatusTab, string> = {
  active: 'محصولات فعال',
  archived: 'محصولات بایگانی‌شده',
  all: 'همه محصولات',
}

function optionalText(value: string): string | null {
  return value.trim() || null
}

function productToForm(product: Product): ProductForm {
  return {
    name: product.name,
    genericName: product.generic_name ?? '',
    barcode: product.barcode ?? '',
    category: product.category ?? '',
    company: product.company ?? '',
    packaging: product.packaging ?? '',
    unit: product.unit,
    shelfLocation: product.shelf_location ?? '',
    purchasePrice: formatIrrToTomanInput(product.purchase_price_irr),
    sellingPrice: formatIrrToTomanInput(product.selling_price_irr),
    reorderPoint: toPersianDigits(product.reorder_point),
  }
}

type ValidationResult =
  | { payload: ProductCreatePayload; errors: FormErrors }
  | { payload: null; errors: FormErrors }

function validateProductForm(form: ProductForm): ValidationResult {
  const errors: FormErrors = {}
  const name = form.name.trim()
  const unit = form.unit.trim()

  if (name.length < 2) {
    errors.name = 'نام محصول باید حداقل ۲ نویسه باشد.'
  }

  const barcodeResult = parseBarcodeInput(form.barcode)
  if (!barcodeResult.valid) {
    errors.barcode = 'بارکد باید بین ۴ تا ۶۴ رقم باشد.'
  }

  if (!unit) {
    errors.unit = 'واحد محصول را وارد کنید؛ مثلاً عدد یا جعبه.'
  }

  const purchaseResult = parseTomanToIrr(form.purchasePrice)
  if (!purchaseResult.valid) {
    errors.purchasePrice = 'قیمت خرید باید عدد صحیح نامنفی به تومان باشد.'
  }

  const sellingResult = parseTomanToIrr(form.sellingPrice)
  if (!sellingResult.valid) {
    errors.sellingPrice = 'قیمت فروش باید عدد صحیح نامنفی به تومان باشد.'
  }

  const reorderResult = parseNonNegativeInteger(form.reorderPoint, reorderPointMaximum)
  if (!reorderResult.valid) {
    errors.reorderPoint = `نقطه سفارش باید عدد صحیح بین ۰ تا ${formatNumber(reorderPointMaximum)} باشد.`
  } else if (reorderResult.value === null) {
    errors.reorderPoint = 'نقطه سفارش را وارد کنید؛ اگر نقطه سفارشی ندارید ۰ بنویسید.'
  }

  if (
    Object.keys(errors).length > 0 ||
    !barcodeResult.valid ||
    !purchaseResult.valid ||
    !sellingResult.valid ||
    !reorderResult.valid
  ) {
    return { payload: null, errors }
  }

  return {
    payload: {
      name,
      generic_name: optionalText(form.genericName),
      barcode: barcodeResult.barcode,
      category: optionalText(form.category),
      company: optionalText(form.company),
      packaging: optionalText(form.packaging),
      unit,
      shelf_location: optionalText(form.shelfLocation),
      purchase_price_irr: purchaseResult.value,
      selling_price_irr: sellingResult.value,
      reorder_point: reorderResult.value ?? 0,
    },
    errors,
  }
}

function ProductTextField({
  field,
  label,
  placeholder,
  maxLength,
  form,
  errors,
  disabled,
  onChange,
  hint,
  required = false,
  ltr = false,
  inputMode,
}: {
  field: FieldName
  label: string
  placeholder: string
  maxLength: number
  form: ProductForm
  errors: FormErrors
  disabled: boolean
  onChange: (field: FieldName, value: string) => void
  hint?: string
  required?: boolean
  ltr?: boolean
  inputMode?: 'text' | 'numeric'
}) {
  const id = fieldElementIds[field]
  const error = errors[field]
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <FormField id={id} label={label} error={error} hint={hint}>
      <input
        id={id}
        name={field}
        type="text"
        inputMode={inputMode}
        dir={ltr ? 'ltr' : undefined}
        autoComplete="off"
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        value={form[field]}
        onChange={(event) => onChange(field, event.target.value)}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${inputClass(Boolean(error))} ${ltr ? 'text-left' : ''}`}
      />
    </FormField>
  )
}

type PendingAction = {
  id: string
  action: ArchiveAction
}

function ProductInfo({
  icon: Icon,
  label,
  value,
  emphasize = false,
}: {
  icon: LucideIcon
  label: string
  value: string | null
  emphasize?: boolean
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
        <Icon size={13} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
        {label}
      </dt>
      <dd
        className={`mt-1 break-words text-xs font-bold ${
          value === null
            ? 'font-medium text-slate-400'
            : emphasize
              ? 'text-emerald-800'
              : 'text-slate-800'
        }`}
      >
        {value ?? 'ثبت نشده'}
      </dd>
    </div>
  )
}

function ProductCard({
  product,
  canEdit,
  isEditing,
  busyAction,
  controlsDisabled,
  onEdit,
  onToggleArchive,
}: {
  product: Product
  canEdit: boolean
  isEditing: boolean
  busyAction: ArchiveAction | null
  controlsDisabled: boolean
  onEdit: (product: Product) => void
  onToggleArchive: (product: Product) => void
}) {
  const purchasePrice =
    product.purchase_price_irr === null
      ? null
      : `${formatIrrAsToman(product.purchase_price_irr)} تومان`
  const sellingPrice =
    product.selling_price_irr === null
      ? null
      : `${formatIrrAsToman(product.selling_price_irr)} تومان`

  return (
    <li
      id={`product-item-${product.id}`}
      className={[
        'rounded-2xl border p-4 transition-colors sm:p-5',
        isEditing
          ? 'border-emerald-300 bg-emerald-50/40 ring-2 ring-emerald-600/10'
          : product.is_archived
            ? 'border-slate-200 bg-slate-100/60'
            : 'border-slate-200/80 bg-slate-50/60',
      ].join(' ')}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={[
              'grid h-11 w-11 shrink-0 place-items-center rounded-2xl',
              product.is_archived
                ? 'bg-slate-200 text-slate-500'
                : 'bg-white text-emerald-700 ring-1 ring-inset ring-emerald-600/10',
            ].join(' ')}
            aria-hidden="true"
          >
            <Package size={20} />
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="break-words text-sm font-extrabold text-slate-900">
                {product.name}
              </h4>
              {product.is_archived && (
                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                  بایگانی‌شده
                </span>
              )}
              {isEditing && (
                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                  در حال ویرایش
                </span>
              )}
            </div>

            {product.generic_name && (
              <p className="mt-1 break-words text-xs leading-5 text-slate-500">
                ماده مؤثره: <span className="font-semibold text-slate-700">{product.generic_name}</span>
              </p>
            )}

            {(product.category || product.barcode) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {product.category && (
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200/80">
                    <Tag size={12} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
                    <span className="break-words">{product.category}</span>
                  </span>
                )}
                {product.barcode && (
                  <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200/80">
                    <Barcode size={12} className="shrink-0 text-emerald-700/80" aria-hidden="true" />
                    <span className="shrink-0 text-slate-400">بارکد</span>
                    <span dir="ltr" className="min-w-0 break-all font-mono">
                      {product.barcode}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {canEdit && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              id={`product-edit-${product.id}`}
              onClick={() => onEdit(product)}
              disabled={controlsDisabled}
              aria-label={`ویرایش ${product.name}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Pencil size={14} aria-hidden="true" />
              ویرایش
            </button>
            <button
              type="button"
              id={`product-archive-${product.id}`}
              onClick={() => onToggleArchive(product)}
              disabled={controlsDisabled}
              aria-label={
                product.is_archived
                  ? `بازگردانی ${product.name}`
                  : `بایگانی ${product.name}`
              }
              className={[
                'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                product.is_archived
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 focus-visible:ring-emerald-600'
                  : 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 focus-visible:ring-rose-500',
              ].join(' ')}
            >
              {busyAction ? (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              ) : product.is_archived ? (
                <ArchiveRestore size={14} aria-hidden="true" />
              ) : (
                <Archive size={14} aria-hidden="true" />
              )}
              {busyAction === 'archive'
                ? 'در حال بایگانی...'
                : busyAction === 'restore'
                  ? 'در حال بازگردانی...'
                  : product.is_archived
                    ? 'بازگردانی'
                    : 'بایگانی'}
            </button>
          </div>
        )}
      </div>

      <dl className="mt-4 grid gap-x-4 gap-y-3.5 border-t border-slate-200/70 pt-4 sm:grid-cols-2 lg:grid-cols-3">
        <ProductInfo icon={Building2} label="شرکت سازنده" value={product.company} />
        <ProductInfo icon={Layers} label="بسته‌بندی" value={product.packaging} />
        <ProductInfo icon={Package} label="واحد" value={product.unit} />
        <ProductInfo icon={MapPin} label="مکان قفسه" value={product.shelf_location} />
        <ProductInfo icon={Coins} label="قیمت خرید" value={purchasePrice} />
        <ProductInfo
          icon={Coins}
          label="قیمت فروش"
          value={sellingPrice}
          emphasize={sellingPrice !== null}
        />
        <ProductInfo
          icon={AlertTriangle}
          label="نقطه سفارش"
          value={`${toPersianDigits(product.reorder_point)} ${product.unit}`}
        />
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200/70 pt-3 text-[11px] leading-5 text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
          ثبت: {formatJalaliDate(new Date(product.created_at))}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
          آخرین ویرایش: {formatJalaliDate(new Date(product.updated_at))}
        </span>
      </div>
    </li>
  )
}

export default function ProductsPage() {
  const { user } = useAuth()
  const canEdit = user?.role === 'owner' || user?.role === 'manager'

  const [listResult, setListResult] = useState<{
    key: string
    products: Product[]
    error: string | null
  } | null>(null)
  const [reloadRound, setReloadRound] = useState(0)

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusTab>('active')
  const requestKey = JSON.stringify([statusFilter, debouncedSearch, reloadRound])

  const [form, setForm] = useState<ProductForm>({ ...emptyProductForm })
  const [formErrors, setFormErrors] = useState<FormErrors>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formNotice, setFormNotice] = useState<string | null>(null)

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [listNotice, setListNotice] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
    }, 300)

    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const controller = new AbortController()

    listProducts(
      {
        search: debouncedSearch || undefined,
        status: statusFilter,
      },
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return
        setListResult({ key: requestKey, products: data, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setListResult({
          key: requestKey,
          products: [],
          error:
            error instanceof ApiError
              ? error.message
              : 'دریافت فهرست محصولات انجام نشد. لطفاً دوباره تلاش کنید.',
        })
      })

    return () => controller.abort()
  }, [requestKey, debouncedSearch, statusFilter])

  const loading = listResult?.key !== requestKey
  const loadError = loading ? null : (listResult?.error ?? null)
  const products = loading || !listResult ? [] : listResult.products

  function focusField(field: FieldName) {
    requestAnimationFrame(() => {
      document.getElementById(fieldElementIds[field])?.focus()
    })
  }

  function focusForm(field: FieldName = 'name') {
    document
      .getElementById('product-form-card')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => {
      document.getElementById(fieldElementIds[field])?.focus({ preventScroll: true })
    }, 250)
  }

  function updateField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    setFormNotice(null)
    if (formErrors[field] || formErrors.form) {
      setFormErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
    }
  }

  function handleRefresh() {
    setActionError(null)
    setListNotice(null)
    setReloadRound((round) => round + 1)
  }

  function handleStatusChange(nextStatus: StatusTab) {
    setStatusFilter(nextStatus)
    setActionError(null)
    setListNotice(null)
  }

  function handleClearSearch() {
    setSearch('')
    setDebouncedSearch('')
    requestAnimationFrame(() => {
      document.getElementById('product-search')?.focus()
    })
  }

  function handleStartEdit(product: Product) {
    setEditingId(product.id)
    setForm(productToForm(product))
    setFormErrors({})
    setFormNotice(null)
    setListNotice(null)
    setActionError(null)
    focusForm('name')
  }

  function handleCancelEdit() {
    setEditingId(null)
    setForm({ ...emptyProductForm })
    setFormErrors({})
    setFormNotice(null)
    focusForm('name')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const { payload, errors } = validateProductForm(form)
    if (!payload) {
      setFormErrors(errors)
      setFormNotice(null)
      setListNotice(null)
      setActionError(null)
      const firstInvalid = fieldOrder.find((field) => errors[field])
      if (firstInvalid) {
        focusField(firstInvalid)
      }
      return
    }

    setSubmitting(true)
    setFormErrors({})
    setFormNotice(null)
    setListNotice(null)
    setActionError(null)

    try {
      if (editingId) {
        const updated = await updateProduct(editingId, payload)
        setEditingId(null)
        setForm({ ...emptyProductForm })
        setFormNotice(`تغییرات محصول «${updated.name}» ذخیره شد.`)
      } else {
        const created = await createProduct(payload)
        setForm({ ...emptyProductForm })
        if (statusFilter !== 'active' || search) {
          setStatusFilter('active')
          setSearch('')
          setDebouncedSearch('')
        }
        setFormNotice(`محصول «${created.name}» به کاتالوگ اضافه شد.`)
      }
      setReloadRound((round) => round + 1)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const message = error.message
        setFormErrors({ barcode: message, form: message })
        focusField('barcode')
      } else {
        setFormErrors({
          form:
            error instanceof ApiError
              ? error.message
              : 'ذخیره محصول انجام نشد. لطفاً دوباره تلاش کنید.',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleToggleArchive(product: Product) {
    const shouldArchive = !product.is_archived
    const action: ArchiveAction = shouldArchive ? 'archive' : 'restore'

    setPendingAction({ id: product.id, action })
    setActionError(null)
    setListNotice(null)
    setFormNotice(null)

    try {
      const updated = await updateProduct(product.id, { is_archived: shouldArchive })
      if (editingId === product.id) {
        setEditingId(null)
        setForm({ ...emptyProductForm })
        setFormErrors({})
      }
      setListNotice(
        shouldArchive
          ? `محصول «${updated.name}» بایگانی شد و از فهرست محصولات فعال کنار گذاشته شد.`
          : `محصول «${updated.name}» از بایگانی بازگردانی شد.`,
      )
      setReloadRound((round) => round + 1)
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'تغییر وضعیت محصول انجام نشد. لطفاً دوباره تلاش کنید.',
      )
    } finally {
      setPendingAction(null)
    }
  }

  if (!user) {
    return null
  }

  const roleLabel = roleLabels[user.role]
  const controlsDisabled = submitting || pendingAction !== null
  const resultCountLabel = loading
    ? 'در حال دریافت محصولات...'
    : loadError
      ? 'دریافت فهرست انجام نشد'
      : `${toPersianDigits(products.length)} محصول${debouncedSearch ? ' در نتیجه جستجو' : ''}`

  return (
    <WorkspaceShell activePage="products">
      <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <Package size={13} aria-hidden="true" />
            کاتالوگ داروخانه
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            محصولات داروخانه
          </h2>
          <p className="mt-2 text-sm leading-7 text-slate-500">
            {canEdit
              ? 'داروها و اقلام داروخانه را با بارکد، دسته‌بندی، قیمت تومانی و محل نگهداری ثبت کنید. محصولات قدیمی را بایگانی کنید تا سابقه آن‌ها حفظ شود.'
              : 'محصولات ثبت‌شده داروخانه را جستجو و مشاهده کنید. افزودن، ویرایش و بایگانی محصولات در اختیار مالک و مدیر داروخانه است.'}
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            id="products-add-button"
            onClick={() => focusForm('name')}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-lg shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 lg:self-auto"
          >
            <PackagePlus size={17} aria-hidden="true" />
            افزودن محصول جدید
          </button>
        )}
      </section>

      <div
        className={[
          'mt-6 grid items-start gap-6',
          canEdit ? 'xl:grid-cols-[minmax(0,1fr)_400px]' : '',
        ].join(' ')}
      >
        {canEdit && (
          <section
            id="product-form-card"
            aria-labelledby="product-form-title"
            className="order-1 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:order-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
                  {editingId ? (
                    <Pencil size={20} aria-hidden="true" />
                  ) : (
                    <PackagePlus size={20} aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h3 id="product-form-title" className="text-base font-extrabold text-slate-900">
                    {editingId ? 'ویرایش محصول' : 'افزودن محصول جدید'}
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {editingId
                      ? 'مشخصات محصول را ویرایش کنید؛ تغییرات در کاتالوگ داروخانه ذخیره می‌شود.'
                      : 'مشخصات دارو را وارد کنید؛ فقط نام و واحد الزامی هستند.'}
                  </p>
                </div>
              </div>
              {editingId && (
                <button
                  type="button"
                  id="product-cancel-edit"
                  onClick={handleCancelEdit}
                  disabled={submitting}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X size={13} aria-hidden="true" />
                  انصراف
                </button>
              )}
            </div>

            <div className="mt-5">
              <FormNotice message={formNotice ?? undefined} />
              <FormAlert message={formErrors.form} />
            </div>

            <form onSubmit={handleSubmit} noValidate>
              <div className="space-y-4">
                <p className="text-[11px] font-bold tracking-wide text-slate-400">اطلاعات اصلی</p>
                <ProductTextField
                  field="name"
                  label="نام محصول"
                  placeholder="مثلاً استامینوفن ۵۰۰"
                  maxLength={200}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  required
                />
                <ProductTextField
                  field="genericName"
                  label="نام ژنریک / ماده مؤثره (اختیاری)"
                  placeholder="مثلاً Paracetamol"
                  maxLength={200}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                />
                <ProductTextField
                  field="barcode"
                  label="بارکد (اختیاری)"
                  placeholder="مثلاً ۶۲۶۱۲۳۴۵۶۷۸"
                  maxLength={80}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  hint="۴ تا ۶۴ رقم؛ فاصله و خط تیره پذیرفته می‌شود. بارکد در هر داروخانه یکتا است."
                  ltr
                />
                <ProductTextField
                  field="category"
                  label="دسته‌بندی (اختیاری)"
                  placeholder="مثلاً قرص، شربت، قطره"
                  maxLength={100}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                />
              </div>

              <div className="mt-6 space-y-4 border-t border-slate-100 pt-5">
                <p className="text-[11px] font-bold tracking-wide text-slate-400">
                  بسته‌بندی و نگهداری
                </p>
                <ProductTextField
                  field="unit"
                  label="واحد محصول"
                  placeholder="مثلاً عدد، جعبه، شیشه"
                  maxLength={30}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  hint="واحد شمارش موجودی؛ پیش‌فرض «عدد» است."
                  required
                />
                <ProductTextField
                  field="company"
                  label="شرکت سازنده (اختیاری)"
                  placeholder="مثلاً داروسازی ایران"
                  maxLength={150}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                />
                <ProductTextField
                  field="packaging"
                  label="بسته‌بندی (اختیاری)"
                  placeholder="مثلاً جعبه ۲۰ عددی"
                  maxLength={100}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                />
                <ProductTextField
                  field="shelfLocation"
                  label="مکان قفسه (اختیاری)"
                  placeholder="مثلاً قفسه A-2 یا یخچال"
                  maxLength={100}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                />
              </div>

              <div className="mt-6 space-y-4 border-t border-slate-100 pt-5">
                <p className="text-[11px] font-bold tracking-wide text-slate-400">
                  قیمت و نقطه سفارش
                </p>
                <ProductTextField
                  field="purchasePrice"
                  label="قیمت خرید (تومان، اختیاری)"
                  placeholder="مثلاً ۸۵٬۰۰۰"
                  maxLength={24}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  inputMode="numeric"
                  ltr
                />
                <ProductTextField
                  field="sellingPrice"
                  label="قیمت فروش (تومان، اختیاری)"
                  placeholder="مثلاً ۱۲۵٬۰۰۰"
                  maxLength={24}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  inputMode="numeric"
                  ltr
                />
                <ProductTextField
                  field="reorderPoint"
                  label="نقطه سفارش"
                  placeholder="۰"
                  maxLength={16}
                  form={form}
                  errors={formErrors}
                  disabled={submitting}
                  onChange={updateField}
                  hint="حداقل موجودی مطلوب برای هشدار کمبود؛ عدد صحیح نامنفی، پیش‌فرض ۰."
                  inputMode="numeric"
                  ltr
                  required
                />
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] leading-5 text-slate-500 ring-1 ring-inset ring-slate-200/70">
                  قیمت‌ها به تومان وارد می‌شوند و در پایگاه داده به ریال (ضربدر ۱۰) ذخیره
                  می‌گردند. خالی گذاشتن قیمت به معنی «ثبت نشده» است.
                </p>
              </div>

              <div className="mt-6 pt-1">
                <button
                  type="submit"
                  id="product-submit"
                  disabled={submitting}
                  className={primaryButtonClass}
                >
                  {submitting ? (
                    <>
                      <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                      {editingId ? 'در حال ذخیره تغییرات...' : 'در حال ثبت محصول...'}
                    </>
                  ) : editingId ? (
                    <>
                      <Pencil size={17} aria-hidden="true" />
                      ذخیره تغییرات
                    </>
                  ) : (
                    <>
                      <PackagePlus size={18} aria-hidden="true" />
                      ثبت محصول در کاتالوگ
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Product list, search, and status filters */}
        <section
          aria-labelledby="product-list-title"
          className={[
            'rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6',
            canEdit ? 'order-2 xl:order-1' : '',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="product-list-title" className="text-base font-extrabold text-slate-900">
                کاتالوگ محصولات
              </h3>
              <p
                id="products-result-count"
                aria-live="polite"
                className="mt-1 text-xs leading-5 text-slate-500"
              >
                {resultCountLabel}
              </p>
            </div>
            <button
              type="button"
              id="products-refresh"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              به‌روزرسانی
            </button>
          </div>

          <div className="mt-5 space-y-3">
            <div>
              <label
                htmlFor="product-search"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                جستجو در محصولات
              </label>
              <div className="relative">
                <Search
                  size={17}
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="product-search"
                  name="product_search"
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  maxLength={100}
                  placeholder="نام دارو، ماده مؤثره، بارکد، شرکت، دسته‌بندی یا قفسه..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      setDebouncedSearch(search.trim())
                    }
                  }}
                  aria-describedby="product-search-hint"
                  className={`${inputClass(false)} ${search.trim() ? 'pl-11' : ''} pr-10`}
                />
                {search.trim() && (
                  <button
                    type="button"
                    id="product-search-clear"
                    onClick={handleClearSearch}
                    aria-label="پاک کردن جستجو"
                    className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <p id="product-search-hint" className="mt-1.5 text-[11px] leading-5 text-slate-500">
                جستجو در همه فیلدهای محصول انجام می‌شود؛ اعداد فارسی و انگلیسی هر دو پذیرفته
                می‌شوند.
              </p>
            </div>

            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="فیلتر وضعیت محصولات"
            >
              {statusTabs.map((tab) => {
                const active = statusFilter === tab.value
                return (
                  <button
                    key={tab.value}
                    type="button"
                    id={`products-tab-${tab.value}`}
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
            <FormAlert message={actionError ?? undefined} />
            <FormNotice message={listNotice} />
          </div>

          {loading ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-50 px-4 py-12 text-center ring-1 ring-inset ring-slate-200/70"
            >
              <LoaderCircle size={26} className="animate-spin text-emerald-700" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-700">در حال دریافت محصولات...</p>
              <p className="text-xs leading-5 text-slate-500">
                فهرست {statusLabels[statusFilter]} بارگذاری می‌شود.
              </p>
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-start gap-2">
                <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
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
          ) : products.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 px-4 py-10 text-center ring-1 ring-inset ring-slate-200/70">
              {debouncedSearch ? (
                <Search size={26} className="mx-auto text-slate-400" aria-hidden="true" />
              ) : statusFilter === 'archived' ? (
                <Archive size={26} className="mx-auto text-slate-400" aria-hidden="true" />
              ) : (
                <CheckCircle2 size={26} className="mx-auto text-slate-400" aria-hidden="true" />
              )}
              <p className="mt-3 text-sm font-bold text-slate-700">
                {debouncedSearch
                  ? 'محصولی با این جستجو پیدا نشد'
                  : statusFilter === 'archived'
                    ? 'محصول بایگانی‌شده‌ای وجود ندارد'
                    : 'هنوز محصولی ثبت نشده است'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">
                {debouncedSearch
                  ? `برای «${debouncedSearch}» در ${statusLabels[statusFilter]} نتیجه‌ای یافت نشد. عبارت دیگری را امتحان کنید یا جستجو را پاک کنید.`
                  : statusFilter === 'archived'
                    ? 'محصولاتی که بایگانی می‌کنید در این بخش نگهداری می‌شوند و می‌توانید آن‌ها را بازگردانی کنید.'
                    : canEdit
                      ? 'نخستین محصول را از فرم افزودن محصول جدید ثبت کنید تا در کاتالوگ داروخانه نمایش داده شود.'
                      : 'پس از ثبت محصول توسط مالک یا مدیر داروخانه، محصولات در این بخش نمایش داده می‌شوند.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {debouncedSearch ? (
                  <button
                    type="button"
                    id="products-empty-clear-search"
                    onClick={handleClearSearch}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    <X size={14} aria-hidden="true" />
                    پاک کردن جستجو
                  </button>
                ) : statusFilter === 'archived' ? (
                  <button
                    type="button"
                    id="products-empty-active"
                    onClick={() => handleStatusChange('active')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    <Package size={14} aria-hidden="true" />
                    نمایش محصولات فعال
                  </button>
                ) : (
                  canEdit && (
                    <button
                      type="button"
                      id="products-empty-add"
                      onClick={() => focusForm('name')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                    >
                      <PackagePlus size={14} aria-hidden="true" />
                      افزودن اولین محصول
                    </button>
                  )
                )}
              </div>
            </div>
          ) : (
            <ul id="products-list" aria-label="فهرست محصولات" className="mt-4 space-y-3">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  canEdit={canEdit}
                  isEditing={editingId === product.id}
                  busyAction={pendingAction?.id === product.id ? pendingAction.action : null}
                  controlsDisabled={controlsDisabled}
                  onEdit={handleStartEdit}
                  onToggleArchive={handleToggleArchive}
                />
              ))}
            </ul>
          )}

          <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
            <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <p className="text-xs leading-6 text-slate-600">
              {canEdit
                ? `نقش شما «${roleLabel}» است و می‌توانید محصولات را ثبت، ویرایش و بایگانی کنید. محصولات حذف قطعی نمی‌شوند تا سابقه موجودی و گزارش‌های آینده حفظ شود.`
                : `نقش شما «${roleLabel}» است؛ فقط مشاهده و جستجوی محصولات برای شما فعال است. افزودن، ویرایش و بایگانی در اختیار مالک یا مدیر داروخانه است.`}
            </p>
          </div>
        </section>
      </div>
    </WorkspaceShell>
  )
}
