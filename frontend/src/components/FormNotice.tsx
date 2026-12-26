import { CheckCircle2 } from 'lucide-react'

/** Form-level success message for completed actions. */
export default function FormNotice({ message }: { message?: string | null }) {
  if (!message) {
    return null
  }

  return (
    <div
      role="status"
      className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-6 text-emerald-800"
    >
      <CheckCircle2 size={16} className="mt-1 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}
