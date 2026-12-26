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

export type ProductStatusFilter = 'active' | 'archived'

export type Product = {
  id: string
  name: string
  generic_name: string | null
  barcode: string | null
  category: string | null
  company: string | null
  packaging: string | null
  unit: string
  shelf_location: string | null
  purchase_price_irr: number | null
  selling_price_irr: number | null
  reorder_point: number
  is_archived: boolean
  created_at: string
  updated_at: string
}

export type ProductCreatePayload = {
  name: string
  generic_name: string | null
  barcode: string | null
  category: string | null
  company: string | null
  packaging: string | null
  unit: string
  shelf_location: string | null
  purchase_price_irr: number | null
  selling_price_irr: number | null
  reorder_point: number
}

export type ProductUpdatePayload = Partial<ProductCreatePayload> & {
  is_archived?: boolean
}

export type ProductListParams = {
  search?: string
  status?: ProductStatusFilter | 'all'
}

export type BatchFilter = 'in_stock' | 'expiring_soon' | 'expired' | 'all'

export type ExpiryStatus = 'valid' | 'expiring_soon' | 'expired'

export type StockMovementType = 'receipt' | 'count' | 'adjustment'

export type InventoryBatch = {
  id: string
  product_id: string
  product_name: string
  product_generic_name: string | null
  product_unit: string
  product_is_archived: boolean
  batch_number: string
  expiry_date: string
  quantity_on_hand: number
  expiry_status: ExpiryStatus
  days_until_expiry: number
  created_at: string
  updated_at: string
}

export type StockMovement = {
  id: string
  product_id: string
  product_name: string
  product_unit: string
  batch_id: string
  batch_number: string
  expiry_date: string
  movement_type: StockMovementType
  quantity_delta: number
  quantity_after: number
  note: string | null
  performed_by_name: string
  performed_by_role: UserRole
  created_at: string
}

export type InventoryOperation = {
  batch: InventoryBatch
  movement: StockMovement
}

export type InventorySummary = {
  in_stock_batches: number
  near_expiry_batches: number
  expired_batches: number
  inventory_value_irr: number
  unpriced_batches: number
  low_stock_products: number
  near_expiry_days: number
}

export type LowStockAlert = {
  product_id: string
  product_name: string
  product_generic_name: string | null
  product_unit: string
  sellable_quantity: number
  reorder_point: number
  shortage: number
}

export type BatchAlert = {
  batch_id: string
  product_id: string
  product_name: string
  product_generic_name: string | null
  product_unit: string
  product_is_archived: boolean
  batch_number: string
  expiry_date: string
  quantity_on_hand: number
  days_until_expiry: number
}

export type InventoryAlerts = {
  generated_for_date: string
  near_expiry_days: number
  low_stock: LowStockAlert[]
  expired: BatchAlert[]
  near_expiry: BatchAlert[]
}

export type ValuationRow = {
  product_id: string
  product_name: string
  product_generic_name: string | null
  product_unit: string
  product_is_archived: boolean
  purchase_price_irr: number | null
  total_quantity: number
  sellable_quantity: number
  expired_quantity: number
  near_expiry_quantity: number
  inventory_value_irr: number | null
}

export type ValuationTotals = {
  product_count: number
  total_quantity: number
  sellable_quantity: number
  expired_quantity: number
  near_expiry_quantity: number
  inventory_value_irr: number
  unpriced_products: number
}

export type InventoryValuationReport = {
  generated_for_date: string
  near_expiry_days: number
  rows: ValuationRow[]
  totals: ValuationTotals
}

export type MovementReportSummary = {
  movement_count: number
  receipt_quantity: number
  count_net_delta: number
  adjustment_net_delta: number
  net_delta: number
}

export type MovementReportParams = {
  from_date?: string
  to_date?: string
}

export type StockMovementReport = {
  from_date: string
  to_date: string
  rows: StockMovement[]
  summary: MovementReportSummary
}

export type BatchExportParams = {
  search?: string
  status?: BatchFilter
  product_id?: string
}

export type ProductImportResult = {
  imported_count: number
}

export type InventoryBatchListParams = {
  search?: string
  status?: BatchFilter
  product_id?: string
}

export type StockMovementListParams = {
  product_id?: string
  batch_id?: string
  movement_type?: StockMovementType
  limit?: number
}

export type ReceiveStockPayload = {
  product_id: string
  batch_number: string
  expiry_date: string
  quantity: number
  note: string | null
}

export type CountBatchPayload = {
  counted_quantity: number
  note: string | null
}

export type AdjustBatchPayload = {
  quantity_delta: number
  note: string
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
  409: 'این مقدار قبلاً ثبت شده است. لطفاً مقدار دیگری وارد کنید.',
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
  try {
    const body = (await response.json()) as ApiErrorBody
    // Server-authored Persian messages (import validation, report range)
    // arrive as a string detail. FastAPI field validation errors arrive as an
    // array and stay hidden behind the generic Persian 422 message below.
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
  formData?: FormData
  signal?: AbortSignal
}

async function request<T>(
  path: string,
  { method = 'GET', body, formData, signal }: RequestOptions = {},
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
      body:
        formData !== undefined
          ? formData
          : body === undefined
            ? undefined
            : JSON.stringify(body),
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

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) {
    return fallback
  }
  const match = /filename="?([^";]+)"?/i.exec(header)
  return match?.[1]?.trim() || fallback
}

/**
 * Download a binary report through fetch so the HttpOnly session cookie is
 * sent and Persian error messages can still be displayed on failure.
 */
async function downloadFile(
  path: string,
  fallbackFilename: string,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      credentials: 'include',
      headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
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

  const blob = await response.blob()
  const filename = filenameFromDisposition(
    response.headers.get('content-disposition'),
    fallbackFilename,
  )
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    URL.revokeObjectURL(url)
  }
}

function reportQuery(params: MovementReportParams): string {
  const query = new URLSearchParams()
  if (params.from_date) {
    query.set('from_date', params.from_date)
  }
  if (params.to_date) {
    query.set('to_date', params.to_date)
  }
  return query.size > 0 ? `?${query.toString()}` : ''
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

export function listProducts(
  params: ProductListParams = {},
  signal?: AbortSignal,
): Promise<Product[]> {
  const query = new URLSearchParams()
  if (params.search?.trim()) {
    query.set('search', params.search.trim())
  }
  if (params.status) {
    query.set('status', params.status)
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<Product[]>(`/products${suffix}`, { signal })
}

export function createProduct(payload: ProductCreatePayload): Promise<Product> {
  return request<Product>('/products', { method: 'POST', body: payload })
}

export function updateProduct(
  productId: string,
  payload: ProductUpdatePayload,
): Promise<Product> {
  return request<Product>(`/products/${productId}`, { method: 'PATCH', body: payload })
}

export function listInventoryBatches(
  params: InventoryBatchListParams = {},
  signal?: AbortSignal,
): Promise<InventoryBatch[]> {
  const query = new URLSearchParams()
  if (params.search?.trim()) {
    query.set('search', params.search.trim())
  }
  if (params.status) {
    query.set('status', params.status)
  }
  if (params.product_id) {
    query.set('product_id', params.product_id)
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<InventoryBatch[]>(`/inventory/batches${suffix}`, { signal })
}

export function receiveStock(payload: ReceiveStockPayload): Promise<InventoryOperation> {
  return request<InventoryOperation>('/inventory/receipts', { method: 'POST', body: payload })
}

export function countInventoryBatch(
  batchId: string,
  payload: CountBatchPayload,
): Promise<InventoryOperation> {
  return request<InventoryOperation>(`/inventory/batches/${batchId}/count`, {
    method: 'POST',
    body: payload,
  })
}

export function adjustInventoryBatch(
  batchId: string,
  payload: AdjustBatchPayload,
): Promise<InventoryOperation> {
  return request<InventoryOperation>(`/inventory/batches/${batchId}/adjustments`, {
    method: 'POST',
    body: payload,
  })
}

export function listStockMovements(
  params: StockMovementListParams = {},
  signal?: AbortSignal,
): Promise<StockMovement[]> {
  const query = new URLSearchParams()
  if (params.product_id) {
    query.set('product_id', params.product_id)
  }
  if (params.batch_id) {
    query.set('batch_id', params.batch_id)
  }
  if (params.movement_type) {
    query.set('movement_type', params.movement_type)
  }
  if (params.limit !== undefined) {
    query.set('limit', String(params.limit))
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<StockMovement[]>(`/inventory/movements${suffix}`, { signal })
}

export function getInventorySummary(signal?: AbortSignal): Promise<InventorySummary> {
  return request<InventorySummary>('/inventory/summary', { signal })
}

export function getInventoryAlerts(signal?: AbortSignal): Promise<InventoryAlerts> {
  return request<InventoryAlerts>('/inventory/alerts', { signal })
}

export function getValuationReport(signal?: AbortSignal): Promise<InventoryValuationReport> {
  return request<InventoryValuationReport>('/reports/valuation', { signal })
}

export function getMovementReport(
  params: MovementReportParams = {},
  signal?: AbortSignal,
): Promise<StockMovementReport> {
  return request<StockMovementReport>(`/reports/movements${reportQuery(params)}`, { signal })
}

export function downloadValuationExcel(signal?: AbortSignal): Promise<void> {
  return downloadFile('/reports/export/valuation.xlsx', 'pharmamind-valuation.xlsx', signal)
}

export function downloadBatchesExcel(
  params: BatchExportParams = {},
  signal?: AbortSignal,
): Promise<void> {
  const query = new URLSearchParams()
  if (params.search?.trim()) {
    query.set('search', params.search.trim())
  }
  if (params.status) {
    query.set('status', params.status)
  }
  if (params.product_id) {
    query.set('product_id', params.product_id)
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return downloadFile(`/reports/export/batches.xlsx${suffix}`, 'pharmamind-batches.xlsx', signal)
}

export function downloadMovementsExcel(
  params: MovementReportParams = {},
  signal?: AbortSignal,
): Promise<void> {
  return downloadFile(
    `/reports/export/movements.xlsx${reportQuery(params)}`,
    'pharmamind-movements.xlsx',
    signal,
  )
}

export function downloadProductImportTemplate(signal?: AbortSignal): Promise<void> {
  return downloadFile(
    '/reports/import/products/template.xlsx',
    'pharmamind-products-template.xlsx',
    signal,
  )
}

export function importProducts(
  file: File,
  signal?: AbortSignal,
): Promise<ProductImportResult> {
  const formData = new FormData()
  formData.append('file', file, file.name)
  return request<ProductImportResult>('/reports/import/products', {
    method: 'POST',
    formData,
    signal,
  })
}

// ---------------------------------------------------------------------------
// M6: Suppliers, loyalty customers, marketplace, analysis, integrations
// ---------------------------------------------------------------------------

export type SupplierStatus = 'active' | 'archived' | 'all'

export type Supplier = {
  id: string
  name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

export type SupplierCreatePayload = {
  name: string
  contact_name?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  notes?: string | null
}

export type SupplierUpdatePayload = Partial<SupplierCreatePayload> & {
  is_archived?: boolean
}

export function listSuppliers(
  params: { search?: string; status?: SupplierStatus } = {},
  signal?: AbortSignal,
): Promise<Supplier[]> {
  const query = new URLSearchParams()
  if (params.search?.trim()) query.set('search', params.search.trim())
  if (params.status) query.set('status', params.status)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<Supplier[]>(`/suppliers${suffix}`, { signal })
}

export function createSupplier(payload: SupplierCreatePayload): Promise<Supplier> {
  return request<Supplier>('/suppliers', { method: 'POST', body: payload })
}

export function updateSupplier(
  supplierId: string,
  payload: SupplierUpdatePayload,
): Promise<Supplier> {
  return request<Supplier>(`/suppliers/${supplierId}`, { method: 'PATCH', body: payload })
}

export type CustomerStatus = 'active' | 'archived' | 'all'
export type LoyaltyTransactionType = 'earn' | 'redeem' | 'adjustment'

export type Customer = {
  id: string
  full_name: string
  mobile_number: string
  notes: string | null
  loyalty_points: number
  is_archived: boolean
  created_at: string
  updated_at: string
}

export type LoyaltyTransaction = {
  id: string
  customer_id: string
  transaction_type: LoyaltyTransactionType
  points_delta: number
  points_after: number
  note: string
  performed_by_name: string
  performed_by_role: UserRole
  created_at: string
}

export type CustomerLoyaltyOperation = {
  customer: Customer
  transaction: LoyaltyTransaction
}

export type CustomerCreatePayload = {
  full_name: string
  mobile_number: string
  notes?: string | null
}

export type CustomerUpdatePayload = Partial<CustomerCreatePayload> & {
  is_archived?: boolean
}

export type LoyaltyTransactionCreatePayload = {
  transaction_type: LoyaltyTransactionType
  points_delta: number
  note: string
}

export function listCustomers(
  params: { search?: string; status?: CustomerStatus } = {},
  signal?: AbortSignal,
): Promise<Customer[]> {
  const query = new URLSearchParams()
  if (params.search?.trim()) query.set('search', params.search.trim())
  if (params.status) query.set('status', params.status)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<Customer[]>(`/customers${suffix}`, { signal })
}

export function createCustomer(payload: CustomerCreatePayload): Promise<Customer> {
  return request<Customer>('/customers', { method: 'POST', body: payload })
}

export function updateCustomer(
  customerId: string,
  payload: CustomerUpdatePayload,
): Promise<Customer> {
  return request<Customer>(`/customers/${customerId}`, { method: 'PATCH', body: payload })
}

export function listLoyaltyTransactions(
  customerId: string,
  signal?: AbortSignal,
): Promise<LoyaltyTransaction[]> {
  return request<LoyaltyTransaction[]>(`/customers/${customerId}/transactions`, { signal })
}

export function addLoyaltyTransaction(
  customerId: string,
  payload: LoyaltyTransactionCreatePayload,
): Promise<CustomerLoyaltyOperation> {
  return request<CustomerLoyaltyOperation>(`/customers/${customerId}/transactions`, {
    method: 'POST',
    body: payload,
  })
}

export type ListingStatus = 'active' | 'closed'
export type ListingStatusFilter = 'active' | 'closed' | 'all'
export type InquiryStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn'
export type InquiryScope = 'received' | 'sent'
export type InquiryTargetStatus = 'accepted' | 'declined' | 'withdrawn'

export type MarketplaceListing = {
  id: string
  title: string
  generic_name: string | null
  category: string | null
  description: string | null
  quantity: number
  unit: string
  unit_price_irr: number
  expiry_date: string | null
  status: ListingStatus
  seller_pharmacy_name: string
  is_own: boolean
  price_source: 'seller_reported'
  price_recorded_at: string
  created_at: string
  updated_at: string
}

export type ListingCreatePayload = {
  title: string
  generic_name?: string | null
  category?: string | null
  description?: string | null
  quantity: number
  unit?: string
  unit_price_irr: number
  expiry_date?: string | null
}

export type ListingUpdatePayload = Partial<ListingCreatePayload> & {
  status?: ListingStatus
}

export type MarketplaceInquiry = {
  id: string
  listing_id: string
  listing_title: string
  listing_unit: string
  listing_unit_price_irr: number
  listing_status: ListingStatus
  quantity: number
  message: string
  status: InquiryStatus
  seller_pharmacy_name: string
  buyer_pharmacy_name: string
  created_by_name: string
  direction: InquiryScope
  created_at: string
  updated_at: string
}

export type InquiryCreatePayload = {
  quantity: number
  message: string
}

export function listMarketplaceListings(
  params: { search?: string } = {},
  signal?: AbortSignal,
): Promise<MarketplaceListing[]> {
  const query = new URLSearchParams()
  if (params.search?.trim()) query.set('search', params.search.trim())
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<MarketplaceListing[]>(`/marketplace/listings${suffix}`, { signal })
}

export function listMyListings(
  params: { status?: ListingStatusFilter } = {},
  signal?: AbortSignal,
): Promise<MarketplaceListing[]> {
  const query = new URLSearchParams()
  if (params.status) query.set('status', params.status)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  return request<MarketplaceListing[]>(`/marketplace/listings/mine${suffix}`, { signal })
}

export function createMarketplaceListing(
  payload: ListingCreatePayload,
): Promise<MarketplaceListing> {
  return request<MarketplaceListing>('/marketplace/listings', { method: 'POST', body: payload })
}

export function updateMarketplaceListing(
  listingId: string,
  payload: ListingUpdatePayload,
): Promise<MarketplaceListing> {
  return request<MarketplaceListing>(`/marketplace/listings/${listingId}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function listInquiries(
  scope: InquiryScope = 'received',
  signal?: AbortSignal,
): Promise<MarketplaceInquiry[]> {
  return request<MarketplaceInquiry[]>(`/marketplace/inquiries?scope=${scope}`, { signal })
}

export function createInquiry(
  listingId: string,
  payload: InquiryCreatePayload,
): Promise<MarketplaceInquiry> {
  return request<MarketplaceInquiry>(`/marketplace/listings/${listingId}/inquiries`, {
    method: 'POST',
    body: payload,
  })
}

export function updateInquiry(
  inquiryId: string,
  payload: { status: InquiryTargetStatus },
): Promise<MarketplaceInquiry> {
  return request<MarketplaceInquiry>(`/marketplace/inquiries/${inquiryId}`, {
    method: 'PATCH',
    body: payload,
  })
}

export type InventoryAnalysisSummary = {
  active_products: number
  archived_products: number
  in_stock_batches: number
  low_stock_products: number
  expired_batches: number
  near_expiry_batches: number
  inventory_value_irr: number
  expired_value_irr: number
  near_expiry_value_irr: number
  unpriced_products: number
  dead_stock_products: number
  dead_stock_value_irr: number
}

export type ReorderRecommendation = {
  product_id: string
  product_name: string
  product_generic_name: string | null
  product_unit: string
  sellable_quantity: number
  reorder_point: number
  shortage: number
  recent_reduction_quantity: number
  recommended_order_quantity: number
}

export type ExpiryRisk = {
  batch_id: string
  product_id: string
  product_name: string
  product_unit: string
  batch_number: string
  expiry_date: string
  days_until_expiry: number
  expiry_state: 'expired' | 'near_expiry'
  quantity_on_hand: number
  stock_value_irr: number | null
}

export type DeadStockRow = {
  product_id: string
  product_name: string
  product_unit: string
  sellable_quantity: number
  stock_value_irr: number | null
}

export type DataQuality = {
  active_products_missing_purchase_price: number
  active_products_missing_selling_price: number
  active_products_missing_barcode: number
}

export type InventoryAnalysis = {
  generated_for_date: string
  window_days: number
  near_expiry_days: number
  analysis_mode: 'deterministic'
  summary: InventoryAnalysisSummary
  reorder_recommendations: ReorderRecommendation[]
  expiry_risks: ExpiryRisk[]
  dead_stock: DeadStockRow[]
  data_quality: DataQuality
  insights: string[]
  disclaimer: string
}

export function getInventoryAnalysis(
  windowDays = 30,
  signal?: AbortSignal,
): Promise<InventoryAnalysis> {
  return request<InventoryAnalysis>(`/intelligence/inventory-analysis?window_days=${windowDays}`, {
    signal,
  })
}

export type IntegrationApiKey = {
  id: string
  name: string
  key_prefix: string
  scopes: string[]
  is_active: boolean
  created_by_name: string
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

export type IntegrationApiKeyCreate = IntegrationApiKey & {
  api_key: string
}

export function listIntegrationApiKeys(signal?: AbortSignal): Promise<IntegrationApiKey[]> {
  return request<IntegrationApiKey[]>('/integrations/api-keys', { signal })
}

export function createIntegrationApiKey(payload: {
  name: string
}): Promise<IntegrationApiKeyCreate> {
  return request<IntegrationApiKeyCreate>('/integrations/api-keys', {
    method: 'POST',
    body: payload,
  })
}

export function revokeIntegrationApiKey(keyId: string): Promise<IntegrationApiKey> {
  return request<IntegrationApiKey>(`/integrations/api-keys/${keyId}/revoke`, {
    method: 'POST',
  })
}
