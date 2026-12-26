"""Deterministic, guardrailed inventory analysis for M6.

All numbers come from permission-scoped database queries for one pharmacy.
No external model is called and no product/stock data leaves the server. The
Persian insights are deterministic summaries of the structured facts returned
with them, following the AI guardrails in docs/architecture.md.
"""

from collections import defaultdict
from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session, contains_eager

from app.core.inventory import MAX_STOCK_QUANTITY, NEAR_EXPIRY_DAYS
from app.core.jalali import format_persian_number
from app.models import InventoryBatch, Product, StockMovement
from app.schemas.intelligence import (
    DataQualityOut,
    DeadStockRowOut,
    ExpiryRiskOut,
    InventoryAnalysisOut,
    InventoryAnalysisSummaryOut,
    ReorderRecommendationOut,
)
from app.services.inventory_service import today_in_tehran
from app.services.report_service import tehran_day_bounds

ANALYSIS_DISCLAIMER = (
    "این تحلیل به‌صورت قاعده‌محور و فقط از داده‌های ثبت‌شده همین داروخانه محاسبه "
    "شده است؛ توصیه درمانی یا تشخیص پزشکی نیست و تصمیم نهایی باید توسط شما "
    "بررسی شود."
)


def _toman_text(irr_value: int) -> str:
    return f"{format_persian_number(irr_value // 10)} تومان"


def inventory_analysis(
    db: Session,
    pharmacy_id: UUID,
    *,
    window_days: int,
) -> InventoryAnalysisOut:
    """Calculate reorder, expiry, dead-stock, and data-quality insights."""

    today = today_in_tehran()
    near_limit = today + timedelta(days=NEAR_EXPIRY_DAYS)
    window_start = today - timedelta(days=window_days - 1)
    start_at, end_at = tehran_day_bounds(window_start, today)

    products = list(
        db.scalars(select(Product).where(Product.pharmacy_id == pharmacy_id)).all()
    )
    active_products = [product for product in products if not product.is_archived]
    archived_count = len(products) - len(active_products)

    batches = list(
        db.scalars(
            select(InventoryBatch)
            .join(InventoryBatch.product)
            .options(contains_eager(InventoryBatch.product))
            .where(
                InventoryBatch.pharmacy_id == pharmacy_id,
                InventoryBatch.quantity_on_hand > 0,
            )
        ).all()
    )

    # Only negative stock movements (fewer counts/adjustments) exist as a
    # recorded-reduction signal; this is not a sales or dispensing ledger.
    reduction_rows = db.execute(
        select(
            StockMovement.product_id,
            func.coalesce(func.sum(-StockMovement.quantity_delta), 0),
        )
        .where(
            StockMovement.pharmacy_id == pharmacy_id,
            StockMovement.created_at >= start_at,
            StockMovement.created_at < end_at,
            StockMovement.quantity_delta < 0,
        )
        .group_by(StockMovement.product_id)
    ).all()
    reductions: dict[UUID, int] = {
        product_id: int(quantity) for product_id, quantity in reduction_rows
    }

    stats: dict[UUID, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "expired": 0, "near": 0}
    )
    products_in_stock: dict[UUID, Product] = {}
    expiry_risks: list[ExpiryRiskOut] = []
    expired_value_irr = 0
    near_expiry_value_irr = 0

    for batch in batches:
        product = batch.product
        products_in_stock[product.id] = product
        quantity = batch.quantity_on_hand
        entry = stats[product.id]
        entry["total"] += quantity
        days_left = (batch.expiry_date - today).days
        price = product.purchase_price_irr

        if days_left < 0:
            entry["expired"] += quantity
            batch_value = price * quantity if price is not None else None
            if batch_value is not None:
                expired_value_irr += batch_value
            expiry_risks.append(
                ExpiryRiskOut(
                    batch_id=batch.id,
                    product_id=product.id,
                    product_name=product.name,
                    product_unit=product.unit,
                    batch_number=batch.batch_number,
                    expiry_date=batch.expiry_date,
                    days_until_expiry=days_left,
                    expiry_state="expired",
                    quantity_on_hand=quantity,
                    stock_value_irr=batch_value,
                )
            )
        elif batch.expiry_date <= near_limit:
            entry["near"] += quantity
            batch_value = price * quantity if price is not None else None
            if batch_value is not None:
                near_expiry_value_irr += batch_value
            expiry_risks.append(
                ExpiryRiskOut(
                    batch_id=batch.id,
                    product_id=product.id,
                    product_name=product.name,
                    product_unit=product.unit,
                    batch_number=batch.batch_number,
                    expiry_date=batch.expiry_date,
                    days_until_expiry=days_left,
                    expiry_state="near_expiry",
                    quantity_on_hand=quantity,
                    stock_value_irr=batch_value,
                )
            )

    expiry_risks.sort(
        key=lambda risk: (
            risk.expiry_date,
            risk.product_name,
            risk.batch_number,
            str(risk.batch_id),
        )
    )

    inventory_value_irr = 0
    unpriced_products = 0
    for product_id, product in products_in_stock.items():
        price = product.purchase_price_irr
        if price is None:
            unpriced_products += 1
        else:
            inventory_value_irr += stats[product_id]["total"] * price

    reorder_recommendations: list[ReorderRecommendationOut] = []
    for product in active_products:
        entry = stats.get(product.id)
        sellable_quantity = (entry["total"] - entry["expired"]) if entry else 0
        if sellable_quantity < product.reorder_point:
            shortage = product.reorder_point - sellable_quantity
            recent_reduction = reductions.get(product.id, 0)
            recommended = min(
                MAX_STOCK_QUANTITY,
                max(shortage, recent_reduction),
            )
            reorder_recommendations.append(
                ReorderRecommendationOut(
                    product_id=product.id,
                    product_name=product.name,
                    product_generic_name=product.generic_name,
                    product_unit=product.unit,
                    sellable_quantity=sellable_quantity,
                    reorder_point=product.reorder_point,
                    shortage=shortage,
                    recent_reduction_quantity=recent_reduction,
                    recommended_order_quantity=recommended,
                )
            )

    reorder_recommendations.sort(
        key=lambda item: (
            -item.shortage,
            item.product_name,
            str(item.product_id),
        )
    )

    dead_stock: list[DeadStockRowOut] = []
    dead_stock_value_irr = 0
    for product in active_products:
        entry = stats.get(product.id)
        sellable_quantity = (entry["total"] - entry["expired"]) if entry else 0
        if sellable_quantity <= 0 or reductions.get(product.id, 0) > 0:
            continue
        price = product.purchase_price_irr
        stock_value = sellable_quantity * price if price is not None else None
        if stock_value is not None:
            dead_stock_value_irr += stock_value
        dead_stock.append(
            DeadStockRowOut(
                product_id=product.id,
                product_name=product.name,
                product_unit=product.unit,
                sellable_quantity=sellable_quantity,
                stock_value_irr=stock_value,
            )
        )

    dead_stock.sort(
        key=lambda row: (
            row.stock_value_irr is None,
            -(row.stock_value_irr or 0),
            row.product_name,
            str(row.product_id),
        )
    )

    data_quality = DataQualityOut(
        active_products_missing_purchase_price=sum(
            1 for product in active_products if product.purchase_price_irr is None
        ),
        active_products_missing_selling_price=sum(
            1 for product in active_products if product.selling_price_irr is None
        ),
        active_products_missing_barcode=sum(
            1 for product in active_products if not product.barcode
        ),
    )

    expired_batch_count = sum(1 for risk in expiry_risks if risk.expiry_state == "expired")
    near_expiry_batch_count = len(expiry_risks) - expired_batch_count
    summary = InventoryAnalysisSummaryOut(
        active_products=len(active_products),
        archived_products=archived_count,
        in_stock_batches=len(batches),
        low_stock_products=len(reorder_recommendations),
        expired_batches=expired_batch_count,
        near_expiry_batches=near_expiry_batch_count,
        inventory_value_irr=inventory_value_irr,
        expired_value_irr=expired_value_irr,
        near_expiry_value_irr=near_expiry_value_irr,
        unpriced_products=unpriced_products,
        dead_stock_products=len(dead_stock),
        dead_stock_value_irr=dead_stock_value_irr,
    )

    insights: list[str] = []
    if reorder_recommendations:
        total_shortage = sum(item.shortage for item in reorder_recommendations)
        total_recommended = sum(
            item.recommended_order_quantity for item in reorder_recommendations
        )
        insights.append(
            f"{format_persian_number(len(reorder_recommendations))} محصول فعال زیر "
            f"نقطه سفارش است؛ مجموع کمبود "
            f"{format_persian_number(total_shortage)} واحد و مجموع مقدار پیشنهادی "
            f"برای سفارش {format_persian_number(total_recommended)} واحد است."
        )
    else:
        insights.append("هیچ محصول فعالی زیر نقطه سفارش نیست.")

    if expiry_risks:
        at_risk_value = expired_value_irr + near_expiry_value_irr
        insights.append(
            f"در حال حاضر {format_persian_number(expired_batch_count)} بچ منقضی و "
            f"{format_persian_number(near_expiry_batch_count)} بچ نزدیک به انقضا "
            f"(تا {format_persian_number(NEAR_EXPIRY_DAYS)} روز آینده) با موجودی ثبت "
            f"شده وجود دارد؛ ارزش کالاهای قیمت‌دار در این بچ‌ها "
            f"{_toman_text(at_risk_value)} است."
        )
    else:
        insights.append("بچ منقضی یا نزدیک به انقضا با موجودی ثبت نشده است.")

    if dead_stock:
        insights.append(
            f"{format_persian_number(len(dead_stock))} محصول فعال دارای موجودی قابل "
            f"فروش در {format_persian_number(window_days)} روز گذشته کاهش موجودی "
            f"ثبت‌شده نداشته‌اند؛ ارزش کالاهای قیمت‌دار آن‌ها "
            f"{_toman_text(dead_stock_value_irr)} است."
        )
    else:
        insights.append(
            "همه محصولات فعال دارای موجودی قابل فروش، در بازه انتخابی حداقل یک "
            "کاهش موجودی ثبت‌شده داشته‌اند."
        )

    if unpriced_products:
        insights.append(
            f"برای {format_persian_number(unpriced_products)} محصول دارای موجودی "
            "قیمت خرید ثبت نشده است؛ ارزش واقعی موجودی ممکن است بیشتر باشد."
        )
    else:
        insights.append("قیمت خرید همه محصولات دارای موجودی ثبت شده است.")

    if (
        data_quality.active_products_missing_selling_price
        or data_quality.active_products_missing_barcode
    ):
        insights.append(
            f"{format_persian_number(data_quality.active_products_missing_barcode)} "
            "محصول فعال فاقد بارکد و "
            f"{format_persian_number(data_quality.active_products_missing_selling_price)} "
            "محصول فاقد قیمت فروش است."
        )

    return InventoryAnalysisOut(
        generated_for_date=today,
        window_days=window_days,
        near_expiry_days=NEAR_EXPIRY_DAYS,
        summary=summary,
        reorder_recommendations=reorder_recommendations,
        expiry_risks=expiry_risks,
        dead_stock=dead_stock,
        data_quality=data_quality,
        insights=insights,
        disclaimer=ANALYSIS_DISCLAIMER,
    )
