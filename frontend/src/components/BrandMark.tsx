import { Pill } from 'lucide-react'

export default function BrandMark({ tone = 'default' }: { tone?: 'default' | 'inverse' }) {
  const inverse = tone === 'inverse'

  return (
    <div className="flex items-center gap-3">
      <div
        className={[
          'grid h-11 w-11 shrink-0 place-items-center rounded-2xl shadow-lg',
          inverse
            ? 'bg-white text-emerald-800 shadow-emerald-950/20'
            : 'bg-emerald-700 text-white shadow-emerald-900/15',
        ].join(' ')}
      >
        <Pill size={23} strokeWidth={2.2} aria-hidden="true" />
      </div>
      <div className="leading-tight">
        <p
          className={[
            'text-base font-extrabold tracking-tight',
            inverse ? 'text-white' : 'text-slate-900',
          ].join(' ')}
        >
          فارمامایند
        </p>
        <p
          className={[
            'mt-0.5 text-[11px] font-medium',
            inverse ? 'text-emerald-100/80' : 'text-slate-500',
          ].join(' ')}
        >
          مدیریت هوشمند داروخانه
        </p>
      </div>
    </div>
  )
}
