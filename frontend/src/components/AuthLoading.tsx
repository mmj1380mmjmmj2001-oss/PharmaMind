import { LoaderCircle } from 'lucide-react'

/** Full-page loading state shown while the session is being checked. */
export default function AuthLoading({ label = 'در حال بررسی وضعیت حساب...' }: { label?: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f5f7f6] px-4" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-700 text-white shadow-lg shadow-emerald-900/15">
          <LoaderCircle size={24} className="animate-spin" aria-hidden="true" />
        </span>
        <p className="text-sm font-bold text-slate-700">{label}</p>
        <p className="text-xs text-slate-500">لطفاً چند لحظه صبر کنید.</p>
      </div>
    </div>
  )
}
