"""Phase 2 concrete services: Owner scoping, AI Demand Prediction, and IoT Cold-Chain Monitoring."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.events import DomainEvent, event_bus
from app.models import (
    AuditLog,
    DemandForecastRecord,
    IoTTemperatureLog,
    Medicine,
    MedicineRequest,
    Notification,
    Order,
    OrderItem,
    Pharmacy,
    PharmacyInventory,
)

COLD_CHAIN_MIN_C = 2.0
COLD_CHAIN_MAX_C = 8.0
AMBIENT_MIN_C = 15.0
AMBIENT_MAX_C = 25.0


def verify_pharmacy_ownership(db: Session, owner_user_id: int, pharmacy_id: int) -> Pharmacy:
    """Ensure a signed-in pharmacy_owner owns the requested pharmacy."""
    pharmacy = db.execute(
        select(Pharmacy).where(Pharmacy.id == pharmacy_id)
    ).scalar_one_or_none()
    if not pharmacy:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pharmacy not found.",
        )
    if pharmacy.owner_user_id != owner_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have ownership permission for this pharmacy.",
        )
    return pharmacy


def create_notification(
    db: Session,
    user_id: int,
    title: str,
    message: str,
    category: str = "system",
    link_path: str | None = None,
) -> Notification:
    """Create a notification record for a user (caller commits)."""
    notif = Notification(
        user_id=user_id,
        title=title[:160],
        message=message,
        category=category,
        link_path=link_path,
        is_read=False,
    )
    db.add(notif)
    return notif


def record_audit_log(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: str | int | None,
    summary: str,
    actor_user_id: int | None = None,
    actor_role: str = "system",
) -> AuditLog:
    """Append an immutable audit log entry and publish a domain event (caller commits)."""
    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        summary=summary[:255],
    )
    db.add(entry)
    event_bus.publish(
        DomainEvent(
            name=action,
            payload={"entity_type": entity_type, "entity_id": entity_id, "summary": summary},
            actor_user_id=actor_user_id,
            actor_role=actor_role,
        )
    )
    return entry


def cold_chain_bounds_for_zone(storage_zone: str) -> tuple[float, float]:
    """Return safe temperature bounds (min_c, max_c) for a storage zone name."""
    lower = storage_zone.lower()
    if any(k in lower for k in ("fridge", "cold", "chill", "vaccine", "insulin", "2-8")):
        return (COLD_CHAIN_MIN_C, COLD_CHAIN_MAX_C)
    return (AMBIENT_MIN_C, AMBIENT_MAX_C)


def ingest_iot_temperature_reading(
    db: Session,
    pharmacy: Pharmacy,
    sensor_id: str,
    storage_zone: str,
    temperature_c: float,
    humidity_pct: float | None = None,
) -> IoTTemperatureLog:
    """Persist an IoT temperature telemetry reading and alert the owner on excursions."""
    min_c, max_c = cold_chain_bounds_for_zone(storage_zone)
    in_range = min_c <= temperature_c <= max_c

    log = IoTTemperatureLog(
        pharmacy_id=pharmacy.id,
        sensor_id=sensor_id.strip(),
        storage_zone=storage_zone.strip(),
        temperature_c=round(float(temperature_c), 2),
        humidity_pct=round(float(humidity_pct), 2) if humidity_pct is not None else None,
        is_within_range=in_range,
        recorded_at=datetime.now(timezone.utc),
    )
    db.add(log)

    if not in_range and pharmacy.owner_user_id:
        create_notification(
            db=db,
            user_id=pharmacy.owner_user_id,
            title=f"Cold-Chain Alert: {pharmacy.name}",
            message=(
                f"Sensor {sensor_id} in {storage_zone} reported {temperature_c:.1f}°C "
                f"(safe range {min_c:.1f}°C–{max_c:.1f}°C)."
            ),
            category="cold_chain",
            link_path="/owner?tab=iot",
        )
        record_audit_log(
            db=db,
            action="iot.excursion",
            entity_type="pharmacy",
            entity_id=pharmacy.id,
            summary=f"Cold-chain excursion {temperature_c:.1f}C on {sensor_id} ({storage_zone})",
            actor_user_id=pharmacy.owner_user_id,
            actor_role="iot_sensor",
        )

    db.commit()
    db.refresh(log)
    return log


def run_demand_forecast_for_pharmacy(
    db: Session,
    pharmacy: Pharmacy,
    lookback_days: int = 30,
    horizon_days: int = 14,
) -> list[dict]:
    """
    Aggregate historical orders and unmet medicine_requests for `pharmacy`,
    compute weighted demand predictions, and persist DemandForecastRecord rows.
    """
    now = datetime.now(timezone.utc)
    window_start = now - timedelta(days=lookback_days)

    inventory_rows = (
        db.execute(
            select(PharmacyInventory)
            .where(PharmacyInventory.pharmacy_id == pharmacy.id)
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )

    order_items = (
        db.execute(
            select(OrderItem, Order.created_at)
            .join(Order, OrderItem.order_id == Order.id)
            .where(Order.pharmacy_id == pharmacy.id, Order.created_at >= window_start)
        )
        .all()
    )

    # Sum ordered units & compute recency weighting (last 7 days weighted 1.4x)
    recent_cutoff = now - timedelta(days=7)
    units_by_med: dict[int, int] = {}
    weighted_units_by_med: dict[int, float] = {}

    for oi, order_dt in order_items:
        units_by_med[oi.medicine_id] = units_by_med.get(oi.medicine_id, 0) + oi.quantity
        dt_aware = (
            order_dt.replace(tzinfo=timezone.utc)
            if order_dt.tzinfo is None
            else order_dt
        )
        weight = 1.4 if dt_aware >= recent_cutoff else 1.0
        weighted_units_by_med[oi.medicine_id] = (
            weighted_units_by_med.get(oi.medicine_id, 0.0) + oi.quantity * weight
        )

    requests_rows = (
        db.execute(
            select(MedicineRequest).where(
                MedicineRequest.created_at >= window_start,
                (MedicineRequest.preferred_pharmacy_id == pharmacy.id)
                | (MedicineRequest.town.ilike(pharmacy.town)),
            )
        )
        .scalars()
        .all()
    )

    unmet_by_name: dict[str, int] = {}
    unmet_qty_by_name: dict[str, int] = {}
    for req in requests_rows:
        key = req.medicine_name.strip().lower()
        unmet_by_name[key] = unmet_by_name.get(key, 0) + 1
        unmet_qty_by_name[key] = unmet_qty_by_name.get(key, 0) + req.quantity_requested

    scale = horizon_days / max(1, lookback_days)
    forecast_outputs: list[dict] = []

    for inv in inventory_rows:
        med = inv.medicine
        if not med:
            continue
        hist_units = units_by_med.get(med.id, 0)
        weighted_units = weighted_units_by_med.get(med.id, 0.0)
        med_key = med.name.strip().lower()

        unmet_count = 0
        unmet_units = 0
        for req_name, cnt in unmet_by_name.items():
            if med_key in req_name or req_name in med_key:
                unmet_count += cnt
                unmet_units += unmet_qty_by_name[req_name]

        # Forecast combines historical velocity + unmet demand signals + low-stock safety buffer
        base_velocity = weighted_units * scale
        unmet_signal = unmet_units * 0.6
        baseline_floor = 2.0 if inv.availability_status in ("Available", "Low Stock") else 0.0
        predicted = round(max(baseline_floor, base_velocity + unmet_signal), 1)
        recommended_restock = max(0, int(round(predicted + inv.reorder_threshold - inv.approximate_quantity)))

        record = DemandForecastRecord(
            pharmacy_id=pharmacy.id,
            medicine_id=med.id,
            town=pharmacy.town,
            period_start=now,
            period_end=now + timedelta(days=horizon_days),
            historical_units_ordered=hist_units,
            unmet_request_count=unmet_count,
            predicted_demand_units=predicted,
            model_version="medvox-demand-v1.0",
        )
        db.add(record)

        forecast_outputs.append(
            {
                "medicine_id": med.id,
                "medicine_name": med.name,
                "brand": med.brand,
                "strength": med.strength,
                "current_stock": inv.approximate_quantity,
                "reorder_threshold": inv.reorder_threshold,
                "historical_units_ordered": hist_units,
                "unmet_request_count": unmet_count,
                "predicted_demand_units": predicted,
                "recommended_restock_units": recommended_restock,
                "urgency": (
                    "High"
                    if recommended_restock >= 10 or inv.approximate_quantity <= 5
                    else ("Medium" if recommended_restock > 0 else "Healthy")
                ),
                "model_version": "medvox-demand-v1.0",
            }
        )

    db.commit()
    forecast_outputs.sort(key=lambda r: (-r["recommended_restock_units"], -r["predicted_demand_units"]))
    return forecast_outputs
