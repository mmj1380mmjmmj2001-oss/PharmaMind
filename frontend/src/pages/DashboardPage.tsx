import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Boxes,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Database,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Package,
  Phone,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useAuth } from '../auth/useAuth'
import BrandMark from '../components/BrandMark'
import FormAlert from '../components/FormAlert'
import { ApiError, getHealth, getReadiness } from '../lib/api'
import { formatJalaliDate, formatMobileForDisplay, toPersianDigits } from '../lib/format'
import { roleLabels } from '../lib/labels'

const appVersion = '0.2.0'
const todayJalali = formatJalaliDate(new Date())

type ConnectionStatus = 'checking' | 'online' | 'offline'

type NavEntry = {
  label: string
  icon: LucideIcon
  active?: boolean
  badge?: string
}

const primaryNav: NavEntry[] = [
  { label: 'داشبورد', icon: LayoutDashboard, active: true },
  { label: 'محصولات', icon: Package, badge: 'به‌زودی' },
  { label: 'موجودی و انبار', icon: Boxes, badge: 'به‌زودی' },
  { label: 'خرید و تأمین', icon: ShoppingCart, badge: 'به‌زودی' },
  { label: 'گزارش‌ها', icon: BarChart3, badge: 'به‌زودی' },
]

const secondaryNav: NavEntry[] = [
  { label: 'کاربران و دسترسی‌ها', icon: Users, badge: 'به‌زودی' },
  { label: 'تنظیمات', icon: Settings, badge: 'به‌زودی' },
]

const nextSteps = [
  {
    title: 'زیرساخت و اسکلت پروژه',
    description: 'API، پایگاه داده و رابط فارسی آماده شدند.',
    state: 'done' as const,
  },
  {
    title: 'ثبت‌نام داروخانه و ورود امن',
    description: 'حساب مالک، نشست امن و نقش‌های کاربری فعال شد.',
    state: 'done' as const,
  },
  {
    title: 'کاربران و سطوح دسترسی',
    description: 'تعریف مدیر و کارمند داروخانه و کنترل دسترسی‌ها.',
    state: 'next' as const,
  },
  {
    title: 'محصولات و موجودی',
    description: 'ثبت دارو، دسته‌ها، قیمت‌ها و مکان نگهداری.',
    state: 'planned' as const,
  },
  {
    title: 'داشبورد، هشدارها و گزارش‌ها',
    description: 'کمبود موجودی، تاریخ انقضا، گردش انبار و خروجی اکسل.',
    state: 'planned' as const,
  },
]

function SidebarNavItem({ item }: { item: NavEntry }) {
  const Icon = item.icon

  return (
    <div
      aria-current={item.active ? 'page' : undefined}
      className={[
        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors',
        item.active
          ? 'bg-emerald-50 font-bold text-emerald-800 ring-1 ring-emerald-600/10'
          : 'font-medium text-slate-500',
      ].join(' ')}
    >
      <Icon
        size={19}
        strokeWidth={item.active ? 2.3 : 1.9}
        className={item.active ? 'text-emerald-700' : 'text-slate-400'}
        aria-hidden="true"
      />
      <span className="flex-1">{item.label}</span>
      {item.active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
      {item.badge && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
          {item.badge}
        </span>
      )}
    </div>
  )
}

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
  caption,
  icon: Icon,
  tone,
}: {
  title: string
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
          <p className="mt-3 text-3xl font-extrabold leading-none text-slate-900">—</p>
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
  const { user, logout } = useAuth()
  const [apiStatus, setApiStatus] = useState<ConnectionStatus>('checking')
  const [apiVersion, setApiVersion] = useState<string | null>(null)
  const [dbStatus, setDbStatus] = useState<ConnectionStatus>('checking')
  const [checkRound, setCheckRound] = useState(0)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)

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

  async function handleLogout() {
    setLoggingOut(true)
    setLogoutError(null)
    try {
      await logout()
      // RequireAuth redirects to /login once the user is cleared.
    } catch (error) {
      setLogoutError(
        error instanceof ApiError
          ? error.message
          : 'خروج از حساب انجام نشد. لطفاً دوباره تلاش کنید.',
      )
      setLoggingOut(false)
    }
  }

  if (!user) {
    return null
  }

  const isChecking = apiStatus === 'checking' || dbStatus === 'checking'

  const pharmacyName = user.pharmacy?.name ?? 'داروخانه'
  const licenseNumber = user.pharmacy?.license_number
  const roleLabel = roleLabels[user.role]
  const avatarLetter = user.full_name.trim().charAt(0) || 'ک'

  return (
    <div className="min-h-screen bg-[#f5f7f6] text-slate-900">
      {/* Desktop sidebar (on the right side in RTL) */}
      <aside className="fixed inset-y-0 right-0 z-30 hidden w-72 flex-col border-l border-slate-200/80 bg-white lg:flex">
        <div className="px-6 pb-5 pt-7">
          <BrandMark />
          <div className="mt-5 flex items-center gap-2.5 rounded-2xl bg-emerald-50/80 px-3 py-2.5 ring-1 ring-inset ring-emerald-600/10">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white text-emerald-700 shadow-sm">
              <Store size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-emerald-700/80">داروخانه فعال</p>
              <p className="truncate text-xs font-extrabold text-emerald-900" title={pharmacyName}>
                {pharmacyName}
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-4">
          <p className="px-3 pb-2 text-[11px] font-bold tracking-wide text-slate-400">فضای کاری</p>
          <nav className="flex flex-col gap-1" aria-label="ناوبری اصلی">
            {primaryNav.map((item) => (
              <SidebarNavItem key={item.label} item={item} />
            ))}
          </nav>

          <p className="px-3 pb-2 pt-6 text-[11px] font-bold tracking-wide text-slate-400">مدیریت</p>
          <nav className="flex flex-col gap-1" aria-label="ناوبری مدیریت">
            {secondaryNav.map((item) => (
              <SidebarNavItem key={item.label} item={item} />
            ))}
          </nav>
        </div>

        <div className="p-4">
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
                <Sparkles size={15} aria-hidden="true" />
              </span>
              <p className="text-xs font-bold text-slate-700">گام بعدی</p>
            </div>
            <p className="mt-2.5 text-xs leading-5 text-slate-500">
              تعریف کاربران داروخانه، نقش‌ها و کنترل دسترسی‌ها در مرحله بعد اضافه می‌شود.
            </p>
          </div>
          <p className="mt-3 text-center text-[10px] text-slate-400">
            نسخه {toPersianDigits(appVersion)}
          </p>
        </div>
      </aside>

      <div className="lg:pr-72">
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <div className="lg:hidden">
                <BrandMark />
              </div>
              <div className="hidden lg:block">
                <p className="text-[11px] font-bold text-emerald-700">{pharmacyName}</p>
                <h1 className="mt-0.5 text-lg font-extrabold text-slate-900">پیشخوان</h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 md:inline-flex">
                <CalendarDays size={14} className="text-emerald-700" aria-hidden="true" />
                {todayJalali}
              </span>

              <div className="hidden items-center gap-2.5 sm:flex">
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-700 text-sm font-extrabold text-white"
                  aria-hidden="true"
                >
                  {avatarLetter}
                </span>
                <div className="hidden text-right xl:block">
                  <p className="max-w-36 truncate text-xs font-bold text-slate-800">
                    {user.full_name}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{roleLabel}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                aria-label="خروج از حساب"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:px-3"
              >
                {loggingOut ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <LogOut size={15} aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{loggingOut ? 'در حال خروج...' : 'خروج'}</span>
              </button>
            </div>
          </div>

          {/* Mobile navigation */}
          <nav
            className="flex gap-2 overflow-x-auto border-t border-slate-100 px-4 py-2 lg:hidden"
            aria-label="ناوبری موبایل"
          >
            {primaryNav.map((item) => {
              const Icon = item.icon
              return (
                <span
                  key={item.label}
                  aria-current={item.active ? 'page' : undefined}
                  className={[
                    'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold',
                    item.active ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-500',
                  ].join(' ')}
                >
                  <Icon size={14} aria-hidden="true" />
                  {item.label}
                </span>
              )
            })}
          </nav>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <FormAlert message={logoutError ?? undefined} />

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
                  حساب شما با نشست امن فعال است. اطلاعات داروخانه «{pharmacyName}» در این داشبورد
                  نمایش داده می‌شود؛ در گام بعدی امکان تعریف کاربران و سطح دسترسی‌ها اضافه می‌شود.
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

          {/* Summary cards - intentionally empty until real inventory data exists */}
          <section
            className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
            aria-label="خلاصه وضعیت"
          >
            <StatCard
              title="محصولات ثبت‌شده"
              caption="پس از تکمیل ماژول محصولات نمایش داده می‌شود."
              icon={Package}
              tone="emerald"
            />
            <StatCard
              title="ارزش موجودی"
              caption="مبلغ به تومان، پس از ثبت موجودی محاسبه می‌شود."
              icon={Wallet}
              tone="sky"
            />
            <StatCard
              title="هشدار کمبود موجودی"
              caption="بر اساس نقطه سفارش هر محصول فعال می‌شود."
              icon={AlertTriangle}
              tone="amber"
            />
            <StatCard
              title="اقلام نزدیک انقضا"
              caption="بر اساس تاریخ انقضای دسته‌های موجود محاسبه می‌شود."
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
                  title="نشست و ورود امن"
                  description="ورود با کوکی HttpOnly و محافظت در برابر درخواست‌های بین‌سایتی فعال است."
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
                  هر مرحله پس از تأیید شما آغاز می‌شود.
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
                          : step.state === 'next'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/25'
                            : 'bg-slate-100 text-slate-500',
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
                        <p
                          className={[
                            'text-sm font-bold',
                            step.state === 'planned' ? 'text-slate-600' : 'text-slate-900',
                          ].join(' ')}
                        >
                          {step.title}
                        </p>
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
                  همه آمار موجودی عمداً خالی هستند؛ تا زمان اتصال داده‌های واقعی، هیچ آمار نمونه یا
                  ساختگی نمایش داده نمی‌شود.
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
        </main>
      </div>
    </div>
  )
}
