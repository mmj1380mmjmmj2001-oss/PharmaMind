"""Request and response shapes for alerts, reports, exports, and imports."""

from datetime import date
from uuid import UUID

from pydantic import BaseModel

from app.schemas.inventory import StockMovementOut


class LowStockAlertOut(BaseModel):
    """An active product whose sellable quantity is below its reorder point."""

    product_id: UUID
    product_name: str
    product_generic_name: str | None
    product_unit: str
    sellable_quantity: int
    reorder_point: int
    shortage: int


class BatchAlertOut(BaseModel):
    """A batch with stock that is expired or nearing expiry."""

    batch_id: UUID
    product_id: UUID
    product_name: str
    product_generic_name: str | None
    product_unit: str
    product_is_archived: bool
    batch_number: str
    expiry_date: date
    quantity_on_hand: int
    days_until_expiry: int


class InventoryAlertsOut(BaseModel):
    """Actionable low-stock and expiry alerts for the signed-in pharmacy."""

    generated_for_date: date
    near_expiry_days: int
    low_stock: list[LowStockAlertOut]
    expired: list[BatchAlertOut]
    near_expiry: list[BatchAlertOut]


class ValuationRowOut(BaseModel):
    """Stock valuation for one product across all its in-stock batches."""

    product_id: UUID
    product_name: str
    product_generic_name: str | None
    product_unit: str
    product_is_archived: bool
    purchase_price_irr: int | None
    total_quantity: int
    sellable_quantity: int
    expired_quantity: int
    near_expiry_quantity: int
    inventory_value_irr: int | None


class ValuationTotalsOut(BaseModel):
    """Totals across every row of the valuation report."""

    product_count: int
    total_quantity: int
    sellable_quantity: int
    expired_quantity: int
    near_expiry_quantity: int
    inventory_value_irr: int
    unpriced_products: int


class InventoryValuationReportOut(BaseModel):
    """Inventory valuation grouped by product."""

    generated_for_date: date
    near_expiry_days: int
    rows: list[ValuationRowOut]
    totals: ValuationTotalsOut


class MovementReportSummaryOut(BaseModel):
    """Net quantities for movements inside the requested Tehran date range."""

    movement_count: int
    receipt_quantity: int
    count_net_delta: int
    adjustment_net_delta: int
    net_delta: int


class StockMovementReportOut(BaseModel):
    """Stock movement ledger entries and totals for a date range."""

    from_date: date
    to_date: date
    rows: list[StockMovementOut]
    summary: MovementReportSummaryOut


class ProductImportResultOut(BaseModel):
    """Result of a successful validated product import."""

    imported_count: int
