/**
 * Typed API client for the PharmaMind backend.
 *
 * In development Vite proxies "/api" to the FastAPI server. In production the
 * frontend and API can be served from the same origin, so no CORS setup is
 * needed. All requests include cookies so the HttpOnly session is sent.
 */

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '')

export type HealthResponse = {
  status: string
  service: string
  version: string
}

export type ReadinessResponse = {
  status: string
  database: string
}

export type UserRole =
  | 'super_admin'
  | 'owner'
  | 'manager'
  | 'employee'
  | 'company_representative'
  | 'distributor'

export type Pharmacy = {
  id: string
  name: string
  license_number: string | null
}

export type User = {
  id: string
  full_name: string
  mobile_number: string
  role: UserRole
  is_active: boolean
  created_at: string
  pharmacy: Pharmacy | null
}

export type StaffRole = 'manager' | 'employee'

export type StaffCreatePayload = {
  full_name: string
  mobile_number: string
  password: string
  role: StaffRole
}

export type StaffUpdatePayload = {
  role?: StaffRole
  is_active?: boolean
}

export type RegisterPayload = {
  pharmacy_name: string
  license_number?: string | null
  owner_full_name: string
  mobile_number: string
  password: string
}

export type LoginPayload = {
  mobile_number: string
  password: string
}

type ApiErrorBody = {
  detail?: string | Array<{ msg?: string }>
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const defaultErrorMessages: Record<number, string> = {
  401: 'نشست شما معتبر نیست یا منقضی شده است. لطفاً دوباره وارد شوید.',
  403: 'اجازه انجام این عملیات را ندارید.',
  404: 'مورد درخواستی پیدا نشد.',
  409: 'این شماره موبایل قبلاً ثبت شده است. اگر حساب دارید، وارد شوید.',
  422: 'اطلاعات واردشده معتبر نیست. لطفاً فیلدها را بررسی کنید.',
  429: 'درخواست‌های بیش از حد؛ کمی بعد دوباره تلاش کنید.',
  500: 'خطای غیرمنتظره‌ای در سرور رخ داد. لطفاً دوباره تلاش کنید.',
}

function messageForStatus(status: number): string {
  return (
    defaultErrorMessages[status] ??
    'درخواست با موفقیت انجام نشد. لطفاً دوباره تلاش کنید.'
  )
}

async function readErrorMessage(response: Response): Promise<string> {
  // Validation errors contain internal field messages, so use the clear
  // Persian default instead of exposing those details.
  if (response.status === 422) {
    return messageForStatus(422)
  }

  try {
    const body = (await response.json()) as ApiErrorBody
    if (typeof body.detail === 'string' && body.detail.trim()) {
      return body.detail
    }
  } catch {
    // The server did not return JSON; use the status-based message below.
  }

  return messageForStatus(response.status)
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  signal?: AbortSignal
}

async function request<T>(
  path: string,
  { method = 'GET', body, signal }: RequestOptions = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }
    throw new ApiError(
      0,
      'ارتباط با سرور برقرار نشد. لطفاً اتصال شبکه و اجرای سرویس API را بررسی کنید.',
    )
  }

  if (!response.ok) {
    throw new ApiError(response.status, await readErrorMessage(response))
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>('/health', { signal })
}

export function getReadiness(signal?: AbortSignal): Promise<ReadinessResponse> {
  return request<ReadinessResponse>('/ready', { signal })
}

export function registerPharmacy(payload: RegisterPayload): Promise<User> {
  return request<User>('/auth/register', { method: 'POST', body: payload })
}

export function login(payload: LoginPayload): Promise<User> {
  return request<User>('/auth/login', { method: 'POST', body: payload })
}

export function logout(): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST' })
}

export function getCurrentUser(signal?: AbortSignal): Promise<User> {
  return request<User>('/auth/me', { signal })
}

export function listStaff(signal?: AbortSignal): Promise<User[]> {
  return request<User[]>('/staff', { signal })
}

export function createStaffMember(payload: StaffCreatePayload): Promise<User> {
  return request<User>('/staff', { method: 'POST', body: payload })
}

export function updateStaffMember(
  staffId: string,
  payload: StaffUpdatePayload,
): Promise<User> {
  return request<User>(`/staff/${staffId}`, { method: 'PATCH', body: payload })
}
