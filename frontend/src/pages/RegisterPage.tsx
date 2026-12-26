import { LoaderCircle, Phone, Store, UserRound, UserRoundPlus } from 'lucide-react'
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

type RegisterForm = {
  pharmacyName: string
  licenseNumber: string
  fullName: string
  mobile: string
  password: string
  confirmPassword: string
}

type FieldName = keyof RegisterForm
type RegisterErrors = Partial<Record<FieldName | 'form', string>>

const emptyForm: RegisterForm = {
  pharmacyName: '',
  licenseNumber: '',
  fullName: '',
  mobile: '',
  password: '',
  confirmPassword: '',
}

const fieldOrder: FieldName[] = [
  'pharmacyName',
  'fullName',
  'mobile',
  'password',
  'confirmPassword',
]

const fieldElementIds: Record<FieldName, string> = {
  pharmacyName: 'register-pharmacy-name',
  licenseNumber: 'register-license-number',
  fullName: 'register-full-name',
  mobile: 'register-mobile',
  password: 'register-password',
  confirmPassword: 'register-confirm-password',
}

export default function RegisterPage() {
  const { register } = useAuth()
  const [form, setForm] = useState<RegisterForm>(emptyForm)
  const [errors, setErrors] = useState<RegisterErrors>({})
  const [submitting, setSubmitting] = useState(false)

  function updateField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field] || errors.form) {
      setErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
    }
  }

  function focusField(field: FieldName) {
    requestAnimationFrame(() => {
      document.getElementById(fieldElementIds[field])?.focus()
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const pharmacyName = form.pharmacyName.trim()
    const licenseNumber = form.licenseNumber.trim()
    const fullName = form.fullName.trim()
    const normalizedMobile = normalizeIranianMobile(form.mobile)
    const nextErrors: RegisterErrors = {}

    if (pharmacyName.length < 2) {
      nextErrors.pharmacyName = 'نام داروخانه باید حداقل ۲ نویسه باشد.'
    }

    if (fullName.length < 2) {
      nextErrors.fullName = 'نام و نام خانوادگی باید حداقل ۲ نویسه باشد.'
    }

    if (!form.mobile.trim()) {
      nextErrors.mobile = 'شماره موبایل را وارد کنید.'
    } else if (!normalizedMobile) {
      nextErrors.mobile = 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.'
    }

    const passwordHasLetter = /\p{L}/u.test(form.password)
    const passwordHasDigit = /\p{Nd}/u.test(form.password)

    if (form.password.length < 8) {
      nextErrors.password = 'رمز عبور باید حداقل ۸ نویسه باشد.'
    } else if (!passwordHasLetter || !passwordHasDigit) {
      nextErrors.password = 'رمز عبور باید شامل حرف و رقم باشد.'
    }

    if (!form.confirmPassword) {
      nextErrors.confirmPassword = 'تکرار رمز عبور را وارد کنید.'
    } else if (form.confirmPassword !== form.password) {
      nextErrors.confirmPassword = 'تکرار رمز عبور با رمز عبور یکسان نیست.'
    }

    const firstInvalid = fieldOrder.find((field) => nextErrors[field])
    if (firstInvalid) {
      setErrors(nextErrors)
      focusField(firstInvalid)
      return
    }

    setSubmitting(true)
    setErrors({})

    try {
      await register({
        pharmacy_name: pharmacyName,
        license_number: licenseNumber || null,
        owner_full_name: fullName,
        mobile_number: normalizedMobile as string,
        password: form.password,
      })
      // PublicOnly redirects to the dashboard once the new owner is signed in.
    } catch (error) {
      setErrors({
        form:
          error instanceof ApiError
            ? error.message
            : 'ثبت‌نام انجام نشد. لطفاً دوباره تلاش کنید.',
      })
      setSubmitting(false)
    }
  }

  return (
    <AuthShell>
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.05)] sm:p-8">
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <Store size={13} aria-hidden="true" />
            ثبت‌نام داروخانه
          </span>
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            ساخت حساب داروخانه
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            حساب داروخانه و کاربر مالک آن را در چند لحظه ایجاد کنید.
          </p>
        </div>

        <FormAlert message={errors.form} />

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField id="register-pharmacy-name" label="نام داروخانه" error={errors.pharmacyName}>
            <div className="relative">
              <Store
                size={17}
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="register-pharmacy-name"
                name="pharmacy_name"
                type="text"
                autoComplete="organization"
                placeholder="نام رسمی داروخانه"
                required
                maxLength={200}
                value={form.pharmacyName}
                onChange={(event) => updateField('pharmacyName', event.target.value)}
                disabled={submitting}
                aria-invalid={errors.pharmacyName ? true : undefined}
                aria-describedby={errors.pharmacyName ? 'register-pharmacy-name-error' : undefined}
                className={`${inputClass(Boolean(errors.pharmacyName))} pr-10`}
              />
            </div>
          </FormField>

          <FormField
            id="register-license-number"
            label="شماره مجوز داروخانه (اختیاری)"
            error={errors.licenseNumber}
            hint="در صورت داشتن مجوز، می‌توانید آن را وارد کنید."
          >
            <input
              id="register-license-number"
              name="license_number"
              type="text"
              placeholder="شماره مجوز"
              maxLength={100}
              value={form.licenseNumber}
              onChange={(event) => updateField('licenseNumber', event.target.value)}
              disabled={submitting}
              aria-invalid={errors.licenseNumber ? true : undefined}
              aria-describedby={
                errors.licenseNumber ? 'register-license-number-error' : 'register-license-number-hint'
              }
              className={inputClass(Boolean(errors.licenseNumber))}
            />
          </FormField>

          <FormField id="register-full-name" label="نام و نام خانوادگی مالک" error={errors.fullName}>
            <div className="relative">
              <UserRound
                size={17}
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="register-full-name"
                name="owner_full_name"
                type="text"
                autoComplete="name"
                placeholder="مثلاً سارا محمدی"
                required
                maxLength={150}
                value={form.fullName}
                onChange={(event) => updateField('fullName', event.target.value)}
                disabled={submitting}
                aria-invalid={errors.fullName ? true : undefined}
                aria-describedby={errors.fullName ? 'register-full-name-error' : undefined}
                className={`${inputClass(Boolean(errors.fullName))} pr-10`}
              />
            </div>
          </FormField>

          <FormField
            id="register-mobile"
            label="شماره موبایل"
            error={errors.mobile}
            hint="با همین شماره می‌توانید وارد حساب خود شوید."
          >
            <div className="relative">
              <Phone
                size={17}
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="register-mobile"
                name="mobile_number"
                type="tel"
                dir="ltr"
                inputMode="tel"
                autoComplete="username"
                placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                required
                maxLength={20}
                value={form.mobile}
                onChange={(event) => updateField('mobile', event.target.value)}
                disabled={submitting}
                aria-invalid={errors.mobile ? true : undefined}
                aria-describedby={
                  errors.mobile ? 'register-mobile-error' : 'register-mobile-hint'
                }
                className={`${inputClass(Boolean(errors.mobile))} pr-10 text-left`}
              />
            </div>
          </FormField>

          <FormField
            id="register-password"
            label="رمز عبور"
            error={errors.password}
            hint="حداقل ۸ نویسه، شامل حرف و رقم."
          >
            <PasswordInput
              id="register-password"
              value={form.password}
              onChange={(value) => updateField('password', value)}
              placeholder="یک رمز عبور قوی انتخاب کنید"
              autoComplete="new-password"
              disabled={submitting}
              hasError={Boolean(errors.password)}
              describedBy={
                errors.password ? 'register-password-error' : 'register-password-hint'
              }
            />
          </FormField>

          <FormField
            id="register-confirm-password"
            label="تکرار رمز عبور"
            error={errors.confirmPassword}
          >
            <PasswordInput
              id="register-confirm-password"
              value={form.confirmPassword}
              onChange={(value) => updateField('confirmPassword', value)}
              placeholder="رمز عبور را دوباره وارد کنید"
              autoComplete="new-password"
              disabled={submitting}
              hasError={Boolean(errors.confirmPassword)}
              describedBy={
                errors.confirmPassword ? 'register-confirm-password-error' : undefined
              }
            />
          </FormField>

          <div className="pt-1">
            <button type="submit" disabled={submitting} className={primaryButtonClass}>
              {submitting ? (
                <>
                  <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                  در حال ساخت حساب...
                </>
              ) : (
                <>
                  <UserRoundPlus size={18} aria-hidden="true" />
                  ثبت‌نام و ورود به داشبورد
                </>
              )}
            </button>
          </div>
        </form>

        <p className="mt-5 text-center text-xs leading-6 text-slate-500">
          قبلاً ثبت‌نام کرده‌اید؟{' '}
          <Link
            to="/login"
            className="font-bold text-emerald-700 underline decoration-emerald-300 underline-offset-4 transition-colors hover:text-emerald-800"
          >
            ورود به حساب
          </Link>
        </p>
      </section>

      <p className="mt-5 text-center text-[11px] leading-5 text-slate-500">
        با ثبت‌نام، شما به‌عنوان مالک داروخانه ثبت می‌شوید و می‌توانید بعداً کاربران بیشتری تعریف
        کنید.
      </p>
    </AuthShell>
  )
}
