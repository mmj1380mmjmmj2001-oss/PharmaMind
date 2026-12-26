import { AlertTriangle, LoaderCircle, RefreshCw } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export function LoadingBlock({
  label,
  hint = 'اطلاعات از داده‌های واقعی داروخانه شما خوانده می‌شود.',
}: {
  label: string
  hint?: string
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-white px-4 py-12 text-center ring-1 ring-inset ring-slate-200/80"
    >
      <LoaderCircle size={26} className="animate-spin text-emerald-700" aria-hidden="true" />
      <p className="text-sm font-bold text-slate-700">{label}</p>
      <p className="text-xs leading-5 text-slate-500">{hint}</p>
    </div>
  )
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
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

export function EmptyBlock({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description: string
}) {
  return (
    <div className="rounded-2xl bg-slate-50 px-4 py-9 text-center ring-1 ring-inset ring-slate-200/70">
      <Icon size={26} className="mx-auto text-slate-400" aria-hidden="true" />
      <p className="mt-3 text-sm font-bold text-slate-700">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">{description}</p>
    </div>
  )
}

export function MetricCard({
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
