import { LoaderCircle, LogIn, Phone } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../auth/useAuth'
import AuthShell from '../components/AuthShell'
import FormAlert from '../components/FormAlert'
import FormField from '../components/FormField'
import PasswordInput from '../components/PasswordInput'
import { ApiError } from '../lib/api'
import { normalizeIranianMobile } from '../lib/format'
import { inputClass, primaryButtonClass } from '../lib/styles'

type LoginErrors = {
  mobile?: string
  password?: string
  form?: string
}

export default function LoginPage() {
  const { login } = useAuth()
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<LoginErrors>({})
  const [submitting, setSubmitting] = useState(false)

  function handleMobileChange(value: string) {
    setMobile(value)
    if (errors.mobile || errors.form) {
      setErrors((current) => ({ ...current, mobile: undefined, form: undefined }))
    }
  }

  function handlePasswordChange(value: string) {
    setPassword(value)
    if (errors.password || errors.form) {
      setErrors((current) => ({ ...current, password: undefined, form: undefined }))
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const normalizedMobile = normalizeIranianMobile(mobile)
    const nextErrors: LoginErrors = {}

    if (!mobile.trim()) {
      nextErrors.mobile = 'شماره موبایل را وارد کنید.'
    } else if (!normalizedMobile) {
      nextErrors.mobile = 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.'
    }

    if (!password) {
      nextErrors.password = 'رمز عبور را وارد کنید.'
    }

    if (nextErrors.mobile || nextErrors.password) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)
    setErrors({})

    try {
      await login({ mobile_number: normalizedMobile as string, password })
      // PublicOnly redirects to the dashboard once the user is set.
    } catch (error) {
      setErrors({
        form:
          error instanceof ApiError
            ? error.message
            : 'ورود ناموفق بود. لطفاً دوباره تلاش کنید.',
      })
      setSubmitting(false)
    }
  }

  return (
    <AuthShell>
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.05)] sm:p-8">
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <LogIn size={13} aria-hidden="true" />
            ورود کاربران
          </span>
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            ورود به فارمامایند
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            با شماره موبایل و رمز عبور خود وارد شوید.
          </p>
        </div>

        <FormAlert message={errors.form} />

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <FormField id="login-mobile" label="شماره موبایل" error={errors.mobile}>
            <div className="relative">
              <Phone
                size={17}
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="login-mobile"
                name="mobile_number"
                type="tel"
                dir="ltr"
                inputMode="tel"
                autoComplete="username"
                placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                required
                maxLength={20}
                value={mobile}
                onChange={(event) => handleMobileChange(event.target.value)}
                disabled={submitting}
                aria-invalid={errors.mobile ? true : undefined}
                aria-describedby={errors.mobile ? 'login-mobile-error' : undefined}
                className={`${inputClass(Boolean(errors.mobile))} pr-10 text-left`}
              />
            </div>
          </FormField>

          <FormField id="login-password" label="رمز عبور" error={errors.password}>
            <PasswordInput
              id="login-password"
              value={password}
              onChange={handlePasswordChange}
              placeholder="رمز عبور خود را وارد کنید"
              autoComplete="current-password"
              disabled={submitting}
              hasError={Boolean(errors.password)}
              describedBy={errors.password ? 'login-password-error' : undefined}
            />
          </FormField>

          <button type="submit" disabled={submitting} className={primaryButtonClass}>
            {submitting ? (
              <>
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                در حال ورود...
              </>
            ) : (
              <>
                <LogIn size={18} aria-hidden="true" />
                ورود به حساب
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-xs leading-6 text-slate-500">
          هنوز داروخانه‌ای ثبت نکرده‌اید؟{' '}
          <Link
            to="/register"
            className="font-bold text-emerald-700 underline decoration-emerald-300 underline-offset-4 transition-colors hover:text-emerald-800"
          >
            ثبت‌نام داروخانه
          </Link>
        </p>
      </section>

      <p className="mt-5 text-center text-[11px] leading-5 text-slate-500">
        رمز عبور شما هرگز به‌صورت متن ساده ذخیره نمی‌شود و نشست شما در کوکی محافظت‌شده نگهداری
        می‌شود.
      </p>
    </AuthShell>
  )
}
