import {
  BarChart3,
  Boxes,
  CalendarDays,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Package,
  Settings,
  Sparkles,
  Store,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import { ApiError } from '../lib/api'
import { appVersion } from '../lib/app-info'
import { formatJalaliDate, toPersianDigits } from '../lib/format'
import { roleLabels } from '../lib/labels'
import BrandMark from './BrandMark'
import FormAlert from './FormAlert'

type ActivePage =
  | 'dashboard'
  | 'staff'
  | 'products'
  | 'inventory'
  | 'reports'
  | 'intelligence'
  | 'marketplace'

type NavEntry = {
  label: string
  icon: LucideIcon
  to?: string
  page?: ActivePage
  badge?: string
  ownerOnly?: boolean
}

const workspaceNav: NavEntry[] = [
  { label: 'داشبورد', icon: LayoutDashboard, to: '/', page: 'dashboard' },
  { label: 'محصولات', icon: Package, to: '/products', page: 'products' },
  { label: 'موجودی و انبار', icon: Boxes, to: '/inventory', page: 'inventory' },
  { label: 'تحلیل هوشمند', icon: Sparkles, to: '/intelligence', page: 'intelligence' },
  { label: 'بازارگاه', icon: Store, to: '/marketplace', page: 'marketplace' },
  { label: 'گزارش‌ها', icon: BarChart3, to: '/reports', page: 'reports' },
]

const managementNav: NavEntry[] = [
  { label: 'کاربران و دسترسی‌ها', icon: Users, to: '/staff', page: 'staff', ownerOnly: true },
  { label: 'تنظیمات', icon: Settings, badge: 'به‌زودی' },
]

const todayJalali = formatJalaliDate(new Date())

function SidebarNavItem({ item, activePage }: { item: NavEntry; activePage: ActivePage }) {
  const Icon = item.icon
  const active = item.page === activePage

  if (!item.to) {
    return (
      <div
        aria-disabled="true"
        title="در مرحله‌های بعدی فعال می‌شود"
        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400"
      >
        <Icon size={19} strokeWidth={1.9} className="text-slate-300" aria-hidden="true" />
        <span className="flex-1">{item.label}</span>
        {item.badge && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-400">
            {item.badge}
          </span>
        )}
      </div>
    )
  }

  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={[
        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
        active
          ? 'bg-emerald-50 font-bold text-emerald-800 ring-1 ring-inset ring-emerald-600/10'
          : 'font-semibold text-slate-600 hover:bg-slate-50 hover:text-emerald-800',
      ].join(' ')}
    >
      <Icon
        size={19}
        strokeWidth={active ? 2.3 : 1.9}
        className={active ? 'text-emerald-700' : 'text-slate-400'}
        aria-hidden="true"
      />
      <span className="flex-1">{item.label}</span>
      {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
    </Link>
  )
}

function MobileNavItem({ item, activePage }: { item: NavEntry; activePage: ActivePage }) {
  const Icon = item.icon
  const active = item.page === activePage

  if (!item.to) {
    return (
      <span
        aria-disabled="true"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400"
      >
        <Icon size={14} aria-hidden="true" />
        {item.label}
      </span>
    )
  }

  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={[
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2',
        active ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-emerald-50',
      ].join(' ')}
    >
      <Icon size={14} aria-hidden="true" />
      {item.label}
    </Link>
  )
}

type WorkspaceShellProps = {
  activePage: ActivePage
  children: ReactNode
}

/**
 * Shared sidebar, top bar, mobile navigation, and logout for signed-in pages.
 * Navigation is convenience only; the API enforces every role permission.
 */
export default function WorkspaceShell({ activePage, children }: WorkspaceShellProps) {
  const { user, logout } = useAuth()
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)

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

  const isOwner = user.role === 'owner'
  const pharmacyName = user.pharmacy?.name ?? 'داروخانه'
  const roleLabel = roleLabels[user.role]
  const avatarLetter = user.full_name.trim().charAt(0) || 'ک'
  const pageTitles: Record<ActivePage, string> = {
    dashboard: 'پیشخوان',
    staff: 'کاربران و دسترسی‌ها',
    products: 'کاتالوگ محصولات',
    inventory: 'موجودی و انبار',
    reports: 'هشدارها و گزارش‌ها',
    intelligence: 'تحلیل هوشمند و رشد',
    marketplace: 'بازارگاه عمده‌فروشی',
  }
  const pageTitle = pageTitles[activePage]

  const visibleManagementNav = managementNav.filter((item) => !item.ownerOnly || isOwner)
  const mobileNav: NavEntry[] = [
    ...workspaceNav.filter((item) => item.to),
    ...visibleManagementNav.filter((item) => item.to),
  ]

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
            {workspaceNav.map((item) => (
              <SidebarNavItem key={item.label} item={item} activePage={activePage} />
            ))}
          </nav>

          <p className="px-3 pb-2 pt-6 text-[11px] font-bold tracking-wide text-slate-400">مدیریت</p>
          <nav className="flex flex-col gap-1" aria-label="ناوبری مدیریت">
            {visibleManagementNav.map((item) => (
              <SidebarNavItem key={item.label} item={item} activePage={activePage} />
            ))}
          </nav>
        </div>

        <div className="p-4">
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
                <Sparkles size={15} aria-hidden="true" />
              </span>
              <p className="text-xs font-bold text-slate-700">نسخه پایدار</p>
            </div>
            <p className="mt-2.5 text-xs leading-5 text-slate-500">
              مقاوم‌سازی امنیتی، محدودسازی درخواست‌ها، آزمون‌های پایانی و راهنمای استقرار تکمیل شد؛ نسخه پایدار آماده انتشار است.
            </p>
          </div>
          <p className="mt-3 text-center text-[10px] text-slate-400">
            نسخه {toPersianDigits(appVersion)}
          </p>
        </div>
      </aside>

      <div className="lg:pr-72">
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <div className="lg:hidden">
                <BrandMark />
              </div>
              <div className="hidden lg:block">
                <p className="text-[11px] font-bold text-emerald-700">{pharmacyName}</p>
                <h1 className="mt-0.5 text-lg font-extrabold text-slate-900">{pageTitle}</h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 md:inline-flex">
                <CalendarDays size={13} className="text-emerald-700" aria-hidden="true" />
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
            {mobileNav.map((item) => (
              <MobileNavItem key={item.label} item={item} activePage={activePage} />
            ))}
          </nav>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <FormAlert message={logoutError ?? undefined} />
          {children}
        </main>
      </div>
    </div>
  )
}
