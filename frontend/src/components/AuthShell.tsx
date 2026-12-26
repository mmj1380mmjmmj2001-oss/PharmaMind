import { ShieldCheck, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import BrandMark from './BrandMark'
import { appVersion } from '../lib/app-info'
import { toPersianDigits } from '../lib/format'

type AuthShellProps = {
  children: ReactNode
}

const highlights: Array<{ icon: LucideIcon; title: string; description: string }> = [
  {
    icon: ShieldCheck,
    title: 'امنیت از اولین قدم',
    description: 'رمز عبور با الگوریتم Argon2id درهم‌سازی می‌شود و نشست شما در کوکی HttpOnly نگهداری می‌شود.',
  },
  {
    icon: Sparkles,
    title: 'طراحی برای داروخانه‌های ایران',
    description: 'رابط کاملاً فارسی و راست‌به‌چپ، با تقویم جلالی و نمایش مبالغ به تومان.',
  },
]

/** Shared visual frame for the login and registration pages. */
export default function AuthShell({ children }: AuthShellProps) {
  return (
    <div className="min-h-screen bg-[#f5f7f6] lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <aside
        className="relative hidden overflow-hidden p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14"
        style={{
          background: 'linear-gradient(145deg, #064e3b 0%, #047857 52%, #0f766e 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-emerald-300/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-teal-300/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 h-[30rem] w-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5"
          aria-hidden="true"
        />

        <div className="relative">
          <BrandMark tone="inverse" />
        </div>

        <div className="relative max-w-lg py-10">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-50 backdrop-blur-sm">
            <Sparkles size={14} aria-hidden="true" />
            مرحله ثبت‌نام و ورود امن
          </span>
          <h1 className="mt-6 text-3xl font-extrabold leading-[1.45] tracking-tight xl:text-4xl">
            مدیریت داروخانه،
            <br />
            ساده‌تر و هوشمندتر
          </h1>
          <p className="mt-4 max-w-md text-sm leading-7 text-emerald-50/85">
            فارمامایند برای کمک به داروخانه‌های ایران ساخته می‌شود؛ از ثبت دارو و کنترل موجودی
            تا هشدارهای تاریخ انقضا در مراحل بعدی.
          </p>

          <ul className="mt-8 space-y-4">
            {highlights.map((item) => {
              const Icon = item.icon
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10 text-emerald-50">
                    <Icon size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-white">{item.title}</p>
                    <p className="mt-1 text-xs leading-6 text-emerald-50/75">
                      {item.description}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="relative flex items-center justify-between text-[11px] text-emerald-100/60">
          <span>فارمامایند · مدیریت هوشمند داروخانه</span>
          <span>نسخه {toPersianDigits(appVersion)}</span>
        </div>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-6 lg:px-10">
        <div className="w-full max-w-md">
          <div className="mb-7 flex items-center justify-between lg:hidden">
            <BrandMark />
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
              نسخه {toPersianDigits(appVersion)}
            </span>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
