import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  LoaderCircle,
  Phone,
  Power,
  PowerOff,
  RefreshCw,
  ShieldCheck,
  UserRound,
  UserRoundPlus,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import FormAlert from '../components/FormAlert'
import FormField from '../components/FormField'
import FormNotice from '../components/FormNotice'
import PasswordInput from '../components/PasswordInput'
import WorkspaceShell from '../components/WorkspaceShell'
import { ApiError, createStaffMember, listStaff, updateStaffMember } from '../lib/api'
import type { StaffRole, StaffUpdatePayload, User, UserRole } from '../lib/api'
import { formatJalaliDate, formatMobileForDisplay, normalizeIranianMobile, toPersianDigits } from '../lib/format'
import { roleLabels } from '../lib/labels'
import { inputClass, primaryButtonClass } from '../lib/styles'

type StaffForm = {
  fullName: string
  mobile: string
  role: StaffRole
  password: string
  confirmPassword: string
}

type FieldName = keyof StaffForm
type FormErrors = Partial<Record<FieldName | 'form', string>>
type UpdateAction = 'role' | 'active'

const emptyForm: StaffForm = {
  fullName: '',
  mobile: '',
  role: 'employee',
  password: '',
  confirmPassword: '',
}

const fieldOrder: FieldName[] = ['fullName', 'mobile', 'password', 'confirmPassword']

const fieldElementIds: Record<FieldName, string> = {
  fullName: 'staff-full-name',
  mobile: 'staff-mobile',
  role: 'staff-role',
  password: 'staff-password',
  confirmPassword: 'staff-confirm-password',
}

const roleTone: Record<UserRole, string> = {
  super_admin: 'bg-purple-50 text-purple-700 ring-purple-600/15',
  owner: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  manager: 'bg-sky-50 text-sky-700 ring-sky-600/15',
  employee: 'bg-slate-100 text-slate-600 ring-slate-500/10',
  company_representative: 'bg-amber-50 text-amber-700 ring-amber-600/15',
  distributor: 'bg-rose-50 text-rose-700 ring-rose-600/15',
}

function sortStaff(members: User[]): User[] {
  return [...members].sort((first, second) => {
    if (first.role === 'owner' && second.role !== 'owner') return -1
    if (second.role === 'owner' && first.role !== 'owner') return 1
    return new Date(first.created_at).getTime() - new Date(second.created_at).getTime()
  })
}

function MetricCard({
  title,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  title: string
  value: string
  hint: string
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
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <p className="mt-3 text-3xl font-extrabold leading-none text-slate-900">{value}</p>
        </div>
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>
          <Icon size={20} strokeWidth={2} aria-hidden="true" />
        </div>
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-400">{hint}</p>
    </article>
  )
}

function StaffListItem({
  member,
  busyAction,
  controlsDisabled,
  onRoleChange,
  onToggleActive,
}: {
  member: User
  busyAction: UpdateAction | null
  controlsDisabled: boolean
  onRoleChange: (member: User, role: StaffRole) => void
  onToggleActive: (member: User) => void
}) {
  const isOwnerAccount = member.role === 'owner'
  const avatarLetter = member.full_name.trim().charAt(0) || 'ک'
  const selectedRole: StaffRole = member.role === 'manager' ? 'manager' : 'employee'

  return (
    <li
      id={`staff-item-${member.id}`}
      className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={[
              'grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-sm font-extrabold',
              member.role === 'owner'
                ? 'bg-emerald-700 text-white shadow-sm shadow-emerald-900/15'
                : member.is_active
                  ? 'bg-white text-emerald-700 ring-1 ring-inset ring-emerald-600/10'
                  : 'bg-slate-200 text-slate-500',
            ].join(' ')}
            aria-hidden="true"
          >
            {avatarLetter}
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="break-words text-sm font-extrabold text-slate-900">
                {member.full_name}
              </p>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${roleTone[member.role]}`}
              >
                {roleLabels[member.role]}
              </span>
              {isOwnerAccount && (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  شما
                </span>
              )}
              {!member.is_active && (
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-inset ring-rose-600/15">
                  غیرفعال
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Phone size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                <span dir="ltr" className="font-medium">
                  {formatMobileForDisplay(member.mobile_number)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                عضویت از {formatJalaliDate(new Date(member.created_at))}
              </span>
            </div>
          </div>
        </div>

        {isOwnerAccount ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl bg-white px-3 py-2 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10 xl:self-center">
            <ShieldCheck size={14} aria-hidden="true" />
            دسترسی کامل مدیریت
          </span>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center xl:shrink-0">
            <div className="relative">
              <label htmlFor={`staff-role-${member.id}`} className="sr-only">
                نقش {member.full_name}
              </label>
              <select
                id={`staff-role-${member.id}`}
                value={selectedRole}
                disabled={controlsDisabled}
                onChange={(event) => onRoleChange(member, event.target.value as StaffRole)}
                aria-label={`نقش ${member.full_name}`}
                className={`h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 sm:w-40 ${
                  busyAction === 'role' ? 'pl-9' : ''
                }`}
              >
                <option value="manager">{roleLabels.manager}</option>
                <option value="employee">{roleLabels.employee}</option>
              </select>
              {busyAction === 'role' && (
                <LoaderCircle
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 animate-spin text-emerald-700"
                  aria-hidden="true"
                />
              )}
            </div>

            <button
              type="button"
              id={`staff-toggle-${member.id}`}
              onClick={() => onToggleActive(member)}
              disabled={controlsDisabled}
              aria-label={
                member.is_active
                  ? `غیرفعال‌سازی ${member.full_name}`
                  : `فعال‌سازی ${member.full_name}`
              }
              className={[
                'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                member.is_active
                  ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                  : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
              ].join(' ')}
            >
              {busyAction === 'active' ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : member.is_active ? (
                <PowerOff size={15} aria-hidden="true" />
              ) : (
                <Power size={15} aria-hidden="true" />
              )}
              {member.is_active ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

export default function StaffPage() {
  const [members, setMembers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadRound, setReloadRound] = useState(0)

  const [form, setForm] = useState<StaffForm>({ ...emptyForm })
  const [formErrors, setFormErrors] = useState<FormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [createNotice, setCreateNotice] = useState<string | null>(null)

  const [pendingUpdate, setPendingUpdate] = useState<{
    id: string
    action: UpdateAction
  } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [listNotice, setListNotice] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    listStaff(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setMembers(sortStaff(data))
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setLoadError(
          error instanceof ApiError
            ? error.message
            : 'دریافت فهرست کاربران انجام نشد. لطفاً دوباره تلاش کنید.',
        )
        setLoading(false)
      })

    return () => controller.abort()
  }, [reloadRound])

  function updateField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    setCreateNotice(null)
    if (formErrors[field] || formErrors.form) {
      setFormErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
    }
  }

  function focusField(field: FieldName) {
    requestAnimationFrame(() => {
      document.getElementById(fieldElementIds[field])?.focus()
    })
  }

  function focusCreateForm() {
    const input = document.getElementById(fieldElementIds.fullName)
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => input?.focus({ preventScroll: true }), 250)
  }

  function handleRefresh() {
    setLoading(true)
    setLoadError(null)
    setActionError(null)
    setListNotice(null)
    setReloadRound((round) => round + 1)
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const fullName = form.fullName.trim()
    const normalizedMobile = normalizeIranianMobile(form.mobile)
    const nextErrors: FormErrors = {}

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
      setFormErrors(nextErrors)
      focusField(firstInvalid)
      return
    }

    setSubmitting(true)
    setFormErrors({})
    setCreateNotice(null)
    setActionError(null)
    setListNotice(null)

    try {
      const created = await createStaffMember({
        full_name: fullName,
        mobile_number: normalizedMobile as string,
        password: form.password,
        role: form.role,
      })
      setMembers((current) => sortStaff([...current, created]))
      setForm({ ...emptyForm })
      setCreateNotice(
        `حساب «${created.full_name}» با نقش «${roleLabels[created.role]}» ایجاد شد.`,
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFormErrors({ mobile: error.message, form: error.message })
        focusField('mobile')
      } else {
        setFormErrors({
          form:
            error instanceof ApiError
              ? error.message
              : 'ایجاد کاربر انجام نشد. لطفاً دوباره تلاش کنید.',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function applyMemberUpdate(
    member: User,
    changes: StaffUpdatePayload,
    action: UpdateAction,
  ) {
    setPendingUpdate({ id: member.id, action })
    setActionError(null)
    setListNotice(null)

    try {
      const updated = await updateStaffMember(member.id, changes)
      setMembers((current) =>
        sortStaff(current.map((item) => (item.id === updated.id ? updated : item))),
      )

      if (action === 'role') {
        setListNotice(
          `نقش «${updated.full_name}» به «${roleLabels[updated.role]}» تغییر کرد.`,
        )
      } else if (updated.is_active) {
        setListNotice(`حساب «${updated.full_name}» فعال شد و می‌تواند دوباره وارد شود.`)
      } else {
        setListNotice(
          `حساب «${updated.full_name}» غیرفعال شد و همه نشست‌های باز آن پایان یافت.`,
        )
      }
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'تغییر حساب انجام نشد. لطفاً دوباره تلاش کنید.',
      )
    } finally {
      setPendingUpdate(null)
    }
  }

  function handleRoleChange(member: User, role: StaffRole) {
    if (role === member.role) return
    void applyMemberUpdate(member, { role }, 'role')
  }

  function handleToggleActive(member: User) {
    void applyMemberUpdate(member, { is_active: !member.is_active }, 'active')
  }

  const dataReady = !loading && !loadError
  const totalCount = members.length
  const activeCount = members.filter((member) => member.is_active).length
  const managerCount = members.filter((member) => member.role === 'manager').length
  const employeeCount = members.filter((member) => member.role === 'employee').length
  const inactiveCount = totalCount - activeCount
  const controlsDisabled = pendingUpdate !== null

  return (
    <WorkspaceShell activePage="staff">
      <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
            <Users size={13} aria-hidden="true" />
            ویژه مالک داروخانه
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            کاربران و دسترسی‌ها
          </h2>
          <p className="mt-2 text-sm leading-7 text-slate-500">
            مدیر و کارمند تعریف کنید، نقش هر نفر را تغییر دهید و حساب‌ها را فعال یا غیرفعال
            کنید. فقط مالک داروخانه به این بخش دسترسی دارد.
          </p>
        </div>

        <button
          type="button"
          id="staff-add-button"
          onClick={focusCreateForm}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white shadow-lg shadow-emerald-900/15 transition-colors hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 lg:self-auto"
        >
          <UserRoundPlus size={17} aria-hidden="true" />
          افزودن کاربر جدید
        </button>
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="خلاصه کاربران">
        <MetricCard
          title="کل کاربران"
          value={dataReady ? toPersianDigits(totalCount) : '—'}
          hint={dataReady ? 'شامل مالک، مدیران و کارمندان' : 'در حال دریافت اطلاعات...'}
          icon={Users}
          tone="emerald"
        />
        <MetricCard
          title="مدیران"
          value={dataReady ? toPersianDigits(managerCount) : '—'}
          hint={dataReady ? 'کاربران با نقش مدیر داروخانه' : 'در حال دریافت اطلاعات...'}
          icon={ShieldCheck}
          tone="sky"
        />
        <MetricCard
          title="کارمندان"
          value={dataReady ? toPersianDigits(employeeCount) : '—'}
          hint={dataReady ? 'کاربران با نقش کارمند داروخانه' : 'در حال دریافت اطلاعات...'}
          icon={UserRound}
          tone="amber"
        />
        <MetricCard
          title="حساب‌های غیرفعال"
          value={dataReady ? toPersianDigits(inactiveCount) : '—'}
          hint={
            dataReady
              ? inactiveCount === 0
                ? 'همه حساب‌ها در حال حاضر فعال هستند'
                : 'ورود و نشست‌های باز این حساب‌ها متوقف شده است'
              : 'در حال دریافت اطلاعات...'
          }
          icon={PowerOff}
          tone="rose"
        />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Create staff form */}
        <section
          id="add-staff"
          aria-labelledby="add-staff-title"
          className="order-1 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:order-2"
        >
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10">
              <UserRoundPlus size={20} aria-hidden="true" />
            </span>
            <div>
              <h3 id="add-staff-title" className="text-base font-extrabold text-slate-900">
                افزودن کاربر جدید
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                حساب مدیر یا کارمند بسازید و رمز عبور اولیه را به او تحویل دهید.
              </p>
            </div>
          </div>

          <div className="mt-5">
            <FormNotice message={createNotice} />
            <FormAlert message={formErrors.form} />
          </div>

          <form onSubmit={handleCreateSubmit} noValidate className="space-y-4">
            <FormField
              id={fieldElementIds.fullName}
              label="نام و نام خانوادگی"
              error={formErrors.fullName}
            >
              <div className="relative">
                <UserRound
                  size={17}
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={fieldElementIds.fullName}
                  name="full_name"
                  type="text"
                  autoComplete="off"
                  placeholder="مثلاً رضا کریمی"
                  required
                  maxLength={150}
                  value={form.fullName}
                  onChange={(event) => updateField('fullName', event.target.value)}
                  disabled={submitting}
                  aria-invalid={formErrors.fullName ? true : undefined}
                  aria-describedby={
                    formErrors.fullName ? `${fieldElementIds.fullName}-error` : undefined
                  }
                  className={`${inputClass(Boolean(formErrors.fullName))} pr-10`}
                />
              </div>
            </FormField>

            <FormField
              id={fieldElementIds.mobile}
              label="شماره موبایل"
              error={formErrors.mobile}
              hint="کاربر با همین شماره و رمز عبور وارد حساب خود می‌شود."
            >
              <div className="relative">
                <Phone
                  size={17}
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={fieldElementIds.mobile}
                  name="mobile_number"
                  type="tel"
                  dir="ltr"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                  required
                  maxLength={20}
                  value={form.mobile}
                  onChange={(event) => updateField('mobile', event.target.value)}
                  disabled={submitting}
                  aria-invalid={formErrors.mobile ? true : undefined}
                  aria-describedby={
                    formErrors.mobile
                      ? `${fieldElementIds.mobile}-error`
                      : `${fieldElementIds.mobile}-hint`
                  }
                  className={`${inputClass(Boolean(formErrors.mobile))} pr-10 text-left`}
                />
              </div>
            </FormField>

            <FormField
              id={fieldElementIds.role}
              label="نقش کاربر"
              hint="فقط مالک می‌تواند کاربران را مدیریت کند؛ مدیر و کارمند به این بخش دسترسی ندارند."
            >
              <select
                id={fieldElementIds.role}
                name="role"
                value={form.role}
                onChange={(event) => updateField('role', event.target.value)}
                disabled={submitting}
                aria-describedby={`${fieldElementIds.role}-hint`}
                className={inputClass(false)}
              >
                <option value="employee">کارمند داروخانه</option>
                <option value="manager">مدیر داروخانه</option>
              </select>
            </FormField>

            <FormField
              id={fieldElementIds.password}
              label="رمز عبور اولیه"
              error={formErrors.password}
              hint="حداقل ۸ نویسه، شامل حرف و رقم."
            >
              <PasswordInput
                id={fieldElementIds.password}
                value={form.password}
                onChange={(value) => updateField('password', value)}
                placeholder="یک رمز عبور قوی انتخاب کنید"
                autoComplete="new-password"
                disabled={submitting}
                hasError={Boolean(formErrors.password)}
                describedBy={
                  formErrors.password
                    ? `${fieldElementIds.password}-error`
                    : `${fieldElementIds.password}-hint`
                }
              />
            </FormField>

            <FormField
              id={fieldElementIds.confirmPassword}
              label="تکرار رمز عبور"
              error={formErrors.confirmPassword}
            >
              <PasswordInput
                id={fieldElementIds.confirmPassword}
                value={form.confirmPassword}
                onChange={(value) => updateField('confirmPassword', value)}
                placeholder="رمز عبور را دوباره وارد کنید"
                autoComplete="new-password"
                disabled={submitting}
                hasError={Boolean(formErrors.confirmPassword)}
                describedBy={
                  formErrors.confirmPassword
                    ? `${fieldElementIds.confirmPassword}-error`
                    : undefined
                }
              />
            </FormField>

            <div className="pt-1">
              <button
                type="submit"
                id="staff-submit"
                disabled={submitting}
                className={primaryButtonClass}
              >
                {submitting ? (
                  <>
                    <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                    در حال ایجاد حساب...
                  </>
                ) : (
                  <>
                    <UserRoundPlus size={18} aria-hidden="true" />
                    ایجاد حساب کاربری
                  </>
                )}
              </button>
            </div>
          </form>

          <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-5 text-slate-500">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            رمز عبور به‌صورت درهم‌سازی‌شده Argon2id ذخیره می‌شود و در پاسخ‌های سامانه نمایش داده
            نمی‌شود.
          </p>
        </section>

        {/* Staff list */}
        <section
          aria-labelledby="staff-list-title"
          className="order-2 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 xl:order-1"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="staff-list-title" className="text-base font-extrabold text-slate-900">
                کاربران داروخانه
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                فهرست واقعی حساب‌های ثبت‌شده در داروخانه شما
              </p>
            </div>
            <button
              type="button"
              id="staff-refresh"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                className={loading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              به‌روزرسانی
            </button>
          </div>

          <div className="mt-4">
            <FormAlert message={actionError ?? undefined} />
            <FormNotice message={listNotice} />
          </div>

          {loading ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-50 px-4 py-12 text-center ring-1 ring-inset ring-slate-200/70"
            >
              <LoaderCircle size={26} className="animate-spin text-emerald-700" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-700">در حال دریافت کاربران...</p>
              <p className="text-xs text-slate-500">فهرست حساب‌های داروخانه بارگذاری می‌شود.</p>
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs leading-6 text-rose-800 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-start gap-2">
                <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </span>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
              >
                <RefreshCw size={14} aria-hidden="true" />
                تلاش دوباره
              </button>
            </div>
          ) : members.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 px-4 py-10 text-center ring-1 ring-inset ring-slate-200/70">
              <CheckCircle2 size={26} className="mx-auto text-slate-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-bold text-slate-700">کاربری یافت نشد</p>
              <p className="mt-1 text-xs text-slate-500">
                نخستین کاربر را از فرم افزودن کاربر جدید تعریف کنید.
              </p>
            </div>
          ) : (
            <ul id="staff-list" className="mt-2 space-y-3">
              {members.map((member) => (
                <StaffListItem
                  key={member.id}
                  member={member}
                  busyAction={pendingUpdate?.id === member.id ? pendingUpdate.action : null}
                  controlsDisabled={controlsDisabled}
                  onRoleChange={handleRoleChange}
                  onToggleActive={handleToggleActive}
                />
              ))}
            </ul>
          )}

          <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
            <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <p className="text-xs leading-6 text-slate-600">
              تغییر نقش فوراً روی حساب کاربر اعمال می‌شود. با غیرفعال‌سازی، همه نشست‌های باز آن
              کاربر پایان می‌یابد و تا فعال‌سازی مجدد نمی‌تواند وارد شود.
            </p>
          </div>
        </section>
      </div>
    </WorkspaceShell>
  )
}
