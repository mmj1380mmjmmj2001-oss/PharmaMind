import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Boxes,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Database,
  LayoutDashboard,
  Package,
  Phone,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Store,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import WorkspaceShell from '../components/WorkspaceShell'
import { getHealth, getInventorySummary, getReadiness, listProducts } from '../lib/api'
import type { InventorySummary } from '../lib/api'
import { appVersion } from '../lib/app-info'
import {
  formatIrrAsToman,
  formatMobileForDisplay,
  toPersianDigits,
} from '../lib/format'
import { roleLabels } from '../lib/labels'

type ConnectionStatus = 'checking' | 'online' | 'offline'

type RoadmapStep = {
  title: string
  description: string
  state: 'done' | 'next'
}

const nextSteps: RoadmapStep[] = [
  {
    title: 'زیرساخت و اسکلت پروژه',
    description: 'API، پایگاه داده و رابط فارسی آماده شدند.',
    state: 'done' as const,
  },
  {
    title: 'ثبت‌نام داروخانه و ورود امن',
    description: 'حساب مالک، نشست امن و محافظت از مسیرها فعال شد.',
    state: 'done' as const,
  },
  {
    title: 'کاربران و سطوح دسترسی',
    description: 'تعریف مدیر و کارمند، تغییر نقش و غیرفعال‌سازی فوری حساب‌ها.',
    state: 'done' as const,
  },
  {
    title: 'محصولات و دسته‌بندی دارو',
    description: 'ثبت دارو، بارکد، قیمت‌ها، مکان قفسه و بایگانی محصولات.',
    state: 'done' as const,
  },
  {
    title: 'موجودی، بچ و تاریخ انقضا',
    description: 'دریافت کالا، شمارش، اصلاح موجودی و تاریخچه حرکات با تاریخ شمسی.',
    state: 'done' as const,
  },
  {
    title: 'هشدارها، گزارش‌ها و خروجی اکسل',
    description: 'گزارش ارزش موجودی و حرکات، خروجی و ورود اکسل و هشدارهای کاربردی.',
    state: 'done' as const,
  },
  {
    title: 'تحلیل هوشمند و بازارگاه',
    description: 'تحلیل قاعده‌محور موجودی، تأمین‌کنندگان، باشگاه مشتریان، بازارگاه و کلیدهای اتصال.',
    state: 'done' as const,
  },
  {
    title: 'مقاوم‌سازی و انتشار',
    description:
      'محدودسازی نرخ درخواست‌ها، سخت‌سازی امنیتی، آزمون‌های پایانی و راهنمای استقرار نسخه پایدار.',
    state: 'done' as const,
  },
]

function AccountItem({
  icon: Icon,
  label,
  value,
  ltr = false,
}: {
  icon: LucideIcon
  label: string
  value: string
  ltr?: boolean
}) {
  return (
    <div className="min-w-0 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
      <dt className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
        <Icon size={14} className="shrink-0 text-emerald-700" aria-hidden="true" />
        {label}
      </dt>
      <dd
        className="mt-2 break-words text-sm font-extrabold leading-6 text-slate-800"
        dir={ltr ? 'ltr' : undefined}
      >
        {value}
      </dd>
    </div>
  )
}

function StatCard({
  title,
  value = '—',
  caption,
  icon: Icon,
  tone,
}: {
  title: string
  value?: string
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
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <p className="mt-3 text-3xl font-extrabold leading-none text-slate-900">{value}</p>
        </div>
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
          <Icon size={20} strokeWidth={2} aria-hidden="true" />
        </div>
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-400">{caption}</p>
    </article>
  )
}

function StatusBadge({
  status,
  onlineLabel = 'متصل',
}: {
  status: ConnectionStatus
  onlineLabel?: string
}) {
  const meta = {
    checking: {
      label: 'در حال بررسی',
      className: 'bg-slate-100 text-slate-600',
      dot: 'bg-slate-400 animate-pulse',
    },
    online: {
      label: onlineLabel,
      className: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10',
      dot: 'bg-emerald-500',
    },
    offline: {
      label: 'قطع',
      className: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/10',
      dot: 'bg-rose-500',
    },
  }[status]

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${meta.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  )
}

function StatusRow({
  icon: Icon,
  title,
  description,
  status,
  onlineLabel,
}: {
  icon: LucideIcon
  title: string
  description: string
  status: ConnectionStatus
  onlineLabel?: string
}) {
  return (
    <div className="flex items-center gap-3 py-4 first:pt-0 last:pb-0">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/70">
        <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-slate-800">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
      </div>
      <StatusBadge status={status} onlineLabel={onlineLabel} />
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const [apiStatus, setApiStatus] = useState<ConnectionStatus>('checking')
  const [apiVersion, setApiVersion] = useState<string | null>(null)
  const [dbStatus, setDbStatus] = useState<ConnectionStatus>('checking')
  const [checkRound, setCheckRound] = useState(0)
  const [statsResult, setStatsResult] = useState<{
    round: number
    catalog: { active: number; archived: number } | null
    inventory: InventorySummary | null
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    Promise.allSettled([
      listProducts({ status: 'active' }, controller.signal),
      listProducts({ status: 'archived' }, controller.signal),
      getInventorySummary(controller.signal),
    ]).then(([activeResult, archivedResult, summaryResult]) => {
      if (controller.signal.aborted) return

      const catalog =
        activeResult.status === 'fulfilled' && archivedResult.status === 'fulfilled'
          ? {
              active: activeResult.value.length,
              archived: archivedResult.value.length,
            }
          : null

      setStatsResult({
        round: checkRound,
        catalog,
        inventory: summaryResult.status === 'fulfilled' ? summaryResult.value : null,
      })
    })

    return () => controller.abort()
  }, [checkRound])

  useEffect(() => {
    const controller = new AbortController()

    Promise.allSettled([getHealth(controller.signal), getReadiness(controller.signal)]).then(
      ([healthResult, readinessResult]) => {
        if (controller.signal.aborted) {
          return
        }

        if (healthResult.status === 'fulfilled' && healthResult.value.status === 'ok') {
          setApiStatus('online')
          setApiVersion(healthResult.value.version)
        } else {
          setApiStatus('offline')
          setApiVersion(null)
        }

        if (
          readinessResult.status === 'fulfilled' &&
          readinessResult.value.status === 'ok' &&
          readinessResult.value.database === 'ok'
        ) {
          setDbStatus('online')
        } else {
          setDbStatus('offline')
        }
      },
    )

    return () => controller.abort()
  }, [checkRound])

  function handleRecheck() {
    setApiStatus('checking')
    setDbStatus('checking')
    setCheckRound((round) => round + 1)
  }

  if (!user) {
    return null
  }

  const isChecking = apiStatus === 'checking' || dbStatus === 'checking'
  const isOwner = user.role === 'owner'

  const pharmacyName = user.pharmacy?.name ?? 'داروخانه'
  const licenseNumber = user.pharmacy?.license_number
  const roleLabel = roleLabels[user.role]
  const catalogLoading = statsResult?.round !== checkRound
  const catalogStats = catalogLoading ? null : (statsResult?.catalog ?? null)
  const inventoryStats = catalogLoading ? null : (statsResult?.inventory ?? null)
  const catalogStatus = catalogLoading ? 'loading' : catalogStats ? 'ready' : 'error'
  const catalogValue =
    catalogStatus === 'ready' && catalogStats ? toPersianDigits(catalogStats.active) : '—'
  const catalogCaption =
    catalogStatus === 'loading'
      ? 'در حال دریافت آمار کاتالوگ...'
      : catalogStatus === 'error' || !catalogStats
        ? 'دریافت آمار کاتالوگ انجام نشد؛ دوباره بررسی کنید.'
        : catalogStats.active === 0
          ? 'هنوز محصولی ثبت نشده است؛ از بخش محصولات اولین دارو را اضافه کنید.'
          : catalogStats.archived > 0
            ? `${toPersianDigits(catalogStats.archived)} محصول در بایگانی نگهداری می‌شود.`
            : 'همه محصولات فعال هستند و محصول بایگانی‌شده‌ای وجود ندارد.'

  const inventoryLoading = catalogLoading
  const inventoryUnavailableCaption = inventoryLoading
    ? 'در حال محاسبه آمار موجودی...'
    : 'دریافت آمار موجودی انجام نشد؛ دوباره بررسی کنید.'

  const inventoryValue = inventoryStats
    ? `${formatIrrAsToman(inventoryStats.inventory_value_irr)} تومان`
    : '—'
  const inventoryValueCaption = inventoryLoading
    ? 'در حال محاسبه ارزش موجودی...'
    : !inventoryStats
      ? inventoryUnavailableCaption
      : inventoryStats.in_stock_batches === 0
        ? 'هنوز بچی با موجودی ثبت نشده است؛ از بخش موجودی دریافت را ثبت کنید.'
        : inventoryStats.unpriced_batches > 0
          ? `${toPersianDigits(inventoryStats.unpriced_batches)} بچ بدون قیمت خرید دارد؛ ارزش آن‌ها محاسبه نشده است.`
          : `${toPersianDigits(inventoryStats.in_stock_batches)} بچ دارای موجودی، بر اساس قیمت خرید محصولات.`

  const lowStockValue = inventoryStats
    ? toPersianDigits(inventoryStats.low_stock_products)
    : '—'
  const lowStockCaption = inventoryLoading
    ? 'در حال بررسی نقطه سفارش محصولات...'
    : !inventoryStats
      ? inventoryUnavailableCaption
      : catalogStats?.active === 0
        ? 'هنوز محصول فعالی برای بررسی کمبود موجودی ثبت نشده است.'
        : inventoryStats.low_stock_products === 0
          ? 'موجودی قابل فروش همه محصولات فعال حداقل به اندازه نقطه سفارش است.'
          : `${toPersianDigits(inventoryStats.low_stock_products)} محصول فعال کمتر از نقطه سفارش موجودی قابل فروش دارد.`

  const nearExpiryValue = inventoryStats
    ? toPersianDigits(inventoryStats.near_expiry_batches)
    : '—'
  const nearExpiryCaption = inventoryLoading
    ? 'در حال بررسی تاریخ انقضای بچ‌ها...'
    : !inventoryStats
      ? inventoryUnavailableCaption
      : inventoryStats.near_expiry_batches > 0
        ? `${toPersianDigits(inventoryStats.near_expiry_batches)} بچ دارای موجودی تا ${toPersianDigits(inventoryStats.near_expiry_days)} روز آینده منقضی می‌شود.`
        : inventoryStats.expired_batches > 0
          ? `${toPersianDigits(inventoryStats.expired_batches)} بچ منقضی با موجودی نیاز به بررسی دارد.`
          : 'بچی نزدیک انقضا یا منقضی با موجودی وجود ندارد.'

  return (
    <WorkspaceShell activePage="dashboard">
      {/* Hero */}
      <section
        className="relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-emerald-950/10 sm:p-8 lg:p-10"
        style={{
          background: 'linear-gradient(135deg, #064e3b 0%, #047857 48%, #0f766e 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full bg-emerald-300/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 left-1/4 h-72 w-72 rounded-full bg-teal-300/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex items-center justify-between gap-8">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-50 backdrop-blur-sm">
              <Sparkles size={14} aria-hidden="true" />
              نسخه {toPersianDigits(appVersion)}
            </span>

            <h2 className="mt-5 text-2xl font-extrabold leading-snug tracking-tight sm:text-3xl lg:text-[2rem]">
              {user.full_name} عزیز، خوش آمدید
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-emerald-50/85 sm:text-[15px]">
              {isOwner
                ? `حساب شما با نشست امن فعال است. اطلاعات داروخانه «${pharmacyName}» نمایش داده می‌شود؛ کاتالوگ داروها را کامل کنید، موجودی انبار را ثبت کنید و همکاران خود را مدیریت کنید.`
                : `حساب شما با نشست امن فعال است. اطلاعات داروخانه «${pharmacyName}» نمایش داده می‌شود و دسترسی‌های شما بر اساس نقش «${roleLabel}» تعیین شده است.`}
            </p>

            <div className="mt-6 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-emerald-50 ring-1 ring-inset ring-white/15">
                <CheckCircle2 size={14} aria-hidden="true" />
                حساب فعال
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-emerald-50 ring-1 ring-inset ring-white/15">
                <Server size={14} aria-hidden="true" />
                {apiStatus === 'online'
                  ? 'API متصل'
                  : apiStatus === 'checking'
                    ? 'بررسی API'
                    : 'API قطع'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-emerald-50 ring-1 ring-inset ring-white/15">
                <Database size={14} aria-hidden="true" />
                {dbStatus === 'online'
                  ? 'پایگاه داده آماده'
                  : dbStatus === 'checking'
                    ? 'بررسی پایگاه داده'
                    : 'پایگاه داده قطع'}
              </span>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                to="/products"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-emerald-800 shadow-lg shadow-emerald-950/10 transition-colors hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800"
              >
                <Package size={16} aria-hidden="true" />
                مشاهده کاتالوگ محصولات
              </Link>
              <Link
                to="/inventory"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-extrabold text-white transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800"
              >
                <Boxes size={16} aria-hidden="true" />
                ورود به موجودی و انبار
              </Link>
              <Link
                to="/reports"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-extrabold text-white transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800"
              >
                <BarChart3 size={16} aria-hidden="true" />
                هشدارها و گزارش‌ها
              </Link>
              {isOwner && (
                <Link
                  to="/staff"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-extrabold text-white transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-800"
                >
                  <Users size={16} aria-hidden="true" />
                  مدیریت کاربران و دسترسی‌ها
                </Link>
              )}
            </div>
          </div>

          <div className="relative hidden w-64 shrink-0 lg:block" aria-hidden="true">
            <div className="absolute -left-8 -top-10 h-40 w-40 rounded-full border border-white/10" />
            <div className="absolute -left-2 -top-4 h-24 w-24 rounded-full border border-white/10" />
            <div className="relative flex h-44 flex-col justify-between rounded-3xl border border-white/15 bg-white/10 p-5 shadow-2xl shadow-emerald-950/20 backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15 text-emerald-50">
                  <ShieldCheck size={22} />
                </span>
                <span className="rounded-full bg-emerald-300/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-50">
                  نشست فعال
                </span>
              </div>
              <div>
                <p className="text-xs text-emerald-100/75">کاربر واردشده</p>
                <p className="mt-1 truncate text-base font-extrabold text-white">
                  {user.full_name}
                </p>
                <p className="mt-1 truncate text-[11px] text-emerald-100/75">
                  {roleLabel} · {pharmacyName}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Real account details from the authenticated session */}
      <section
        className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6"
        aria-label="حساب داروخانه"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">حساب داروخانه شما</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              اطلاعات ثبت‌شده در نشست فعلی شما
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <CheckCircle2 size={14} aria-hidden="true" />
            حساب فعال
          </span>
        </div>

        <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <AccountItem icon={Store} label="نام داروخانه" value={pharmacyName} />
          <AccountItem
            icon={BadgeCheck}
            label="شماره مجوز"
            value={licenseNumber ? toPersianDigits(licenseNumber) : 'ثبت نشده'}
          />
          <AccountItem icon={UserRound} label="نام کاربر" value={user.full_name} />
          <AccountItem icon={ShieldCheck} label="نقش کاربر" value={roleLabel} />
          <AccountItem
            icon={Phone}
            label="شماره موبایل"
            value={formatMobileForDisplay(user.mobile_number)}
            ltr
          />
        </dl>
      </section>

      {/* Summary cards - live catalog and inventory statistics */}
      <section
        className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="خلاصه وضعیت"
      >
        <StatCard
          title="محصولات فعال"
          value={catalogValue}
          caption={catalogCaption}
          icon={Package}
          tone="emerald"
        />
        <StatCard
          title="ارزش موجودی"
          value={inventoryValue}
          caption={inventoryValueCaption}
          icon={Wallet}
          tone="sky"
        />
        <StatCard
          title="هشدار کمبود موجودی"
          value={lowStockValue}
          caption={lowStockCaption}
          icon={AlertTriangle}
          tone="amber"
        />
        <StatCard
          title="بچ‌های نزدیک انقضا"
          value={nearExpiryValue}
          caption={nearExpiryCaption}
          icon={CalendarClock}
          tone="rose"
        />
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-5">
        {/* Live system status */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">وضعیت سامانه</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                بررسی زنده اتصال بخش‌های اصلی در همین لحظه
              </p>
            </div>
            <button
              type="button"
              onClick={handleRecheck}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <RefreshCw
                size={14}
                className={isChecking ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              بررسی مجدد
            </button>
          </div>

          <div className="mt-5 divide-y divide-slate-100">
            <StatusRow
              icon={Server}
              title="سرویس API"
              description={
                apiStatus === 'online'
                  ? `نسخه ${toPersianDigits(apiVersion ?? '')} در حال اجراست و به درخواست‌ها پاسخ می‌دهد.`
                  : apiStatus === 'checking'
                    ? 'در حال دریافت وضعیت از سرویس FastAPI...'
                    : 'سرویس API در دسترس نیست. برای بررسی، بک‌اند را اجرا کنید.'
              }
              status={apiStatus}
              onlineLabel="متصل"
            />
            <StatusRow
              icon={Database}
              title="پایگاه داده PostgreSQL"
              description={
                dbStatus === 'online'
                  ? 'اتصال به پایگاه داده برقرار است و کوئری آزمایشی با موفقیت اجرا شد.'
                  : dbStatus === 'checking'
                    ? 'در حال آزمودن اتصال به پایگاه داده...'
                    : 'اتصال به پایگاه داده برقرار نشد. سرویس PostgreSQL را بررسی کنید.'
              }
              status={dbStatus}
              onlineLabel="آماده"
            />
            <StatusRow
              icon={ShieldCheck}
              title="نشست و کنترل دسترسی"
              description="ورود با کوکی HttpOnly، نقش‌های کاربری و محافظت در برابر درخواست‌های بین‌سایتی فعال است."
              status="online"
              onlineLabel="فعال"
            />
            <StatusRow
              icon={LayoutDashboard}
              title="رابط فارسی و راست‌به‌چپ"
              description="فونت وزیرمتن، چیدمان RTL و طراحی واکنش‌گرا از ابتدا فعال است."
              status="online"
              onlineLabel="فعال"
            />
          </div>
        </section>

        {/* Roadmap */}
        <section className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:col-span-2">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">مسیر ساخت محصول</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              همه مراحل نسخه پایدار تکمیل شده‌اند.
            </p>
          </div>

          <ol className="mt-5 space-y-4">
            {nextSteps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span
                  className={[
                    'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-extrabold',
                    step.state === 'done'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/25',
                  ].join(' ')}
                >
                  {step.state === 'done' ? (
                    <Check size={15} strokeWidth={3} aria-hidden="true" />
                  ) : (
                    toPersianDigits(index + 1)
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-slate-900">{step.title}</p>
                    {step.state === 'done' && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        انجام شد
                      </span>
                    )}
                    {step.state === 'next' && (
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        گام بعدی
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{step.description}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex items-start gap-2.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
            <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <p className="text-xs leading-6 text-slate-600">
              آمار محصولات و موجودی از داده‌های واقعی داروخانه شما خوانده می‌شود؛ ارزش موجودی
              بر اساس قیمت خرید، هشدار کمبود بر اساس نقطه سفارش و اقلام نزدیک انقضا بر اساس
              تاریخ انقضای بچ‌های دارای موجودی محاسبه می‌شوند. تحلیل هوشمند نیز به‌صورت
              قاعده‌محور از همین داده‌ها ساخته می‌شود و جایگزین تصمیم تخصصی نیست.
            </p>
          </div>
        </section>
      </div>

      <footer className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-slate-200/80 pb-2 pt-5 text-[11px] text-slate-400 sm:flex-row">
        <span>فارمامایند · مدیریت هوشمند داروخانه</span>
        <span className="inline-flex items-center gap-1.5">
          <Clock3 size={13} aria-hidden="true" />
          نسخه {toPersianDigits(appVersion)} · ساخته‌شده برای داروخانه‌های ایران
        </span>
      </footer>
    </WorkspaceShell>
  )
}
