/**
 * Small typed API client for the PharmaMind backend.
 *
 * In development Vite proxies "/api" to the FastAPI server. In production the
 * frontend and API can be served from the same origin, so no CORS setup is
 * needed. Cookies are included for the session authentication added in M1.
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

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal,
  })

  if (!response.ok) {
    throw new ApiError(response.status, `Request failed with status ${response.status}`)
  }

  return (await response.json()) as T
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return getJson<HealthResponse>('/health', signal)
}

export function getReadiness(signal?: AbortSignal): Promise<ReadinessResponse> {
  return getJson<ReadinessResponse>('/ready', signal)
}
