import { AlertCircle } from 'lucide-react'

/** Form-level error message returned by the server or a network failure. */
export default function FormAlert({ message }: { message?: string }) {
  if (!message) {
    return null
  }

  return (
    <div
      role="alert"
      className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-6 text-rose-800"
    >
      <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}
