"""Response schemas for deterministic inventory intelligence analysis."""

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel


class InventoryAnalysisSummaryOut(BaseModel):
    """Aggregate facts calculated only from the signed-in pharmacy's records."""

    active_products: int
    archived_products: int
    in_stock_batches: int
    low_stock_products: int
    expired_batches: int
    near_expiry_batches: int
    inventory_value_irr: int
    expired_value_irr: int
    near_expiry_value_irr: int
    unpriced_products: int
    dead_stock_products: int
    dead_stock_value_irr: int


class ReorderRecommendationOut(BaseModel):
    """A deterministic reorder suggestion for one low-stock active product."""

    product_id: UUID
    product_name: str
    product_generic_name: str | None
    product_unit: str
    sellable_quantity: int
    reorder_point: int
    shortage: int
    recent_reduction_quantity: int
    recommended_order_quantity: int


class ExpiryRiskOut(BaseModel):
    """An in-stock batch that is already expired or near expiry."""

    batch_id: UUID
    product_id: UUID
    product_name: str
    product_unit: str
    batch_number: str
    expiry_date: date
    days_until_expiry: int
    expiry_state: Literal["expired", "near_expiry"]
    quantity_on_hand: int
    stock_value_irr: int | None


class DeadStockRowOut(BaseModel):
    """An active product with sellable stock but no recorded reduction in the window."""

    product_id: UUID
    product_name: str
    product_unit: str
    sellable_quantity: int
    stock_value_irr: int | None


class DataQualityOut(BaseModel):
    """Counts of active products missing useful catalog fields."""

    active_products_missing_purchase_price: int
    active_products_missing_selling_price: int
    active_products_missing_barcode: int


class InventoryAnalysisOut(BaseModel):
    """Guardrailed, deterministic inventory analysis with Persian insights."""

    generated_for_date: date
    window_days: int
    near_expiry_days: int
    analysis_mode: Literal["deterministic"] = "deterministic"
    summary: InventoryAnalysisSummaryOut
    reorder_recommendations: list[ReorderRecommendationOut]
    expiry_risks: list[ExpiryRiskOut]
    dead_stock: list[DeadStockRowOut]
    data_quality: DataQualityOut
    insights: list[str]
    disclaimer: str
