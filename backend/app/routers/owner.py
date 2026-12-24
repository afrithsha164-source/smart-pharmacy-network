"""Pharmacy Owner Portal, Inventory, Order Fulfillment, IoT Cold-Chain & AI Demand Forecasting APIs."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
import csv
import io
import hmac
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.database import get_db
from app.models import (
    IoTTemperatureLog,
    Medicine,
    MedicineRequest,
    Order,
    OrderStatusHistory,
    Pharmacy,
    PharmacyInventory,
    User,
)
from app.routers.orders import _to_order_out
from app.routers.pharmacies import _summarize_pharmacy
from app.routers.requests import _to_request_out
from app.schemas import (
    BulkInventoryCsvRequest,
    DEMO_STOCK_DISCLAIMER,
    DemandForecastItemOut,
    IoTReadingCreateRequest,
    IoTReadingOut,
    LoginRequest,
    MedicineRequestOut,
    OrderOut,
    OwnerAnalyticsOut,
    OwnerAnalyticsTopMedicineOut,
    OwnerInventoryItemOut,
    OwnerInventoryUpsertRequest,
    OwnerOrderStatusUpdateRequest,
    OwnerPharmacyCreateRequest,
    OwnerPharmacyUpdateRequest,
    OwnerRequestStatusUpdateRequest,
    PRESCRIPTION_NOTICE,
    PharmacySummaryOut,
    PortalRegisterRequest,
    PortalTokenResponse,
    PortalUserOut,
    RiderLocationUpdateRequest,
)
from app.security import (
    create_access_token,
    hash_password,
    require_role,
    verify_password,
)
from app.services.phase2_services import (
    create_notification,
    ingest_iot_temperature_reading,
    record_audit_log,
    run_demand_forecast_for_pharmacy,
    verify_pharmacy_ownership,
)
from app.services.email import send_email
from app.utils import compute_availability_status, format_approximate_stock

router = APIRouter(tags=["Portal & Pharmacy Owner"])


def _to_portal_user_out(db: Session, user: User) -> PortalUserOut:
    count = (
        db.execute(
            select(func.count(Pharmacy.id)).where(Pharmacy.owner_user_id == user.id)
        ).scalar()
        or 0
    )
    return PortalUserOut(
        id=user.id,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        created_at=user.created_at,
        owned_pharmacy_count=int(count),
    )


# ---------------------------------------------------------------------------
# Portal Auth (pharmacy_owner & admin)
# ---------------------------------------------------------------------------


@router.post("/api/portal/login", response_model=PortalTokenResponse)
def portal_login(payload: LoginRequest, db: Session = Depends(get_db)) -> PortalTokenResponse:
    """Authenticate a pharmacy_owner or admin user."""
    normalized_email = payload.email.strip().lower()
    user = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This portal account has been deactivated.",
        )
    if user.role not in ("pharmacy_owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This login is reserved for Pharmacy Owners and Administrators.",
        )
    token, expires_in = create_access_token(user.id, user.role, user.email)
    return PortalTokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=_to_portal_user_out(db, user),
    )


@router.post("/api/portal/register", response_model=PortalTokenResponse, status_code=status.HTTP_201_CREATED)
def portal_register_owner(
    payload: PortalRegisterRequest,
    db: Session = Depends(get_db),
) -> PortalTokenResponse:
    """Register a new pharmacy owner account and optionally onboard their first pharmacy branch."""
    normalized_email = payload.email.strip().lower()
    existing = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role="pharmacy_owner",
        is_active=True,
    )
    db.add(user)
    db.flush()

    if payload.pharmacy is not None:
        p_data = payload.pharmacy
        dup_lic = db.execute(
            select(Pharmacy).where(Pharmacy.license_number == p_data.license_number.strip())
        ).scalar_one_or_none()
        if dup_lic:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A pharmacy with this license number is already registered.",
            )
        pharmacy = Pharmacy(
            owner_user_id=user.id,
            name=p_data.name.strip(),
            license_number=p_data.license_number.strip(),
            town=p_data.town.strip(),
            locality=p_data.locality.strip(),
            address_line=p_data.address_line.strip(),
            postal_code=p_data.postal_code.strip(),
            phone=p_data.phone.strip(),
            email=p_data.email.strip().lower(),
            opening_hours=p_data.opening_hours.strip(),
            latitude=p_data.latitude,
            longitude=p_data.longitude,
            supports_delivery=p_data.supports_delivery,
            supports_pickup=p_data.supports_pickup,
            delivery_fee=p_data.delivery_fee,
            is_featured=False,
            is_verified=False,
            is_24_hours=p_data.is_24_hours,
            is_active=True,
            is_demo_data=False,
        )
        db.add(pharmacy)

    db.commit()
    db.refresh(user)
    token, expires_in = create_access_token(user.id, user.role, user.email)
    return PortalTokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=_to_portal_user_out(db, user),
    )


@router.get("/api/portal/me", response_model=PortalUserOut)
def portal_me(
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> PortalUserOut:
    """Return profile for the authenticated pharmacy owner or admin."""
    return _to_portal_user_out(db, current_user)


# ---------------------------------------------------------------------------
# Owner Pharmacies
# ---------------------------------------------------------------------------


@router.get("/api/owner/pharmacies", response_model=list[PharmacySummaryOut])
def list_owner_pharmacies(
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[PharmacySummaryOut]:
    """List pharmacies owned by the current pharmacy owner (or all for admin)."""
    stmt = select(Pharmacy).options(
        selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine)
    )
    if current_user.role != "admin":
        stmt = stmt.where(Pharmacy.owner_user_id == current_user.id)
    pharmacies = db.execute(stmt.order_by(Pharmacy.name.asc())).scalars().all()
    return [_summarize_pharmacy(p, p.latitude, p.longitude) for p in pharmacies]


@router.post("/api/owner/pharmacies", response_model=PharmacySummaryOut, status_code=status.HTTP_201_CREATED)
def create_owner_pharmacy(
    payload: OwnerPharmacyCreateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> PharmacySummaryOut:
    """Onboard a new pharmacy branch under the authenticated owner."""
    dup_lic = db.execute(
        select(Pharmacy).where(Pharmacy.license_number == payload.license_number.strip())
    ).scalar_one_or_none()
    if dup_lic:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pharmacy with this license number is already registered.",
        )

    pharmacy = Pharmacy(
        owner_user_id=current_user.id,
        name=payload.name.strip(),
        license_number=payload.license_number.strip(),
        town=payload.town.strip(),
        locality=payload.locality.strip(),
        address_line=payload.address_line.strip(),
        postal_code=payload.postal_code.strip(),
        phone=payload.phone.strip(),
        email=payload.email.strip().lower(),
        opening_hours=payload.opening_hours.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        supports_delivery=payload.supports_delivery,
        supports_pickup=payload.supports_pickup,
        delivery_fee=payload.delivery_fee,
        is_featured=False,
        is_verified=current_user.role == "admin",
        is_24_hours=payload.is_24_hours,
        is_active=True,
        is_demo_data=False,
    )
    db.add(pharmacy)
    db.commit()
    loaded = db.execute(
        select(Pharmacy)
        .where(Pharmacy.id == pharmacy.id)
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
    ).scalar_one()
    return _summarize_pharmacy(loaded, loaded.latitude, loaded.longitude)


def _owner_pharmacy_or_admin(db: Session, user: User, pharmacy_id: int) -> Pharmacy:
    if user.role == "admin":
        pharmacy = db.execute(select(Pharmacy).where(Pharmacy.id == pharmacy_id)).scalar_one_or_none()
        if not pharmacy:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found.")
        return pharmacy
    return verify_pharmacy_ownership(db, user.id, pharmacy_id)


@router.patch("/api/owner/pharmacies/{pharmacy_id}", response_model=PharmacySummaryOut)
def update_owner_pharmacy(
    pharmacy_id: int,
    payload: OwnerPharmacyUpdateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> PharmacySummaryOut:
    """Update pharmacy profile details for an owned branch."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    for field in (
        "name",
        "town",
        "locality",
        "address_line",
        "postal_code",
        "phone",
        "opening_hours",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(pharmacy, field, val.strip())
    if payload.email is not None:
        pharmacy.email = payload.email.strip().lower()
    if payload.supports_delivery is not None:
        pharmacy.supports_delivery = payload.supports_delivery
    if payload.supports_pickup is not None:
        pharmacy.supports_pickup = payload.supports_pickup
    if payload.delivery_fee is not None:
        pharmacy.delivery_fee = payload.delivery_fee
    if payload.is_24_hours is not None:
        pharmacy.is_24_hours = payload.is_24_hours

    pharmacy.updated_at = datetime.now(timezone.utc)
    db.commit()
    loaded = db.execute(
        select(Pharmacy)
        .where(Pharmacy.id == pharmacy.id)
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
    ).scalar_one()
    return _summarize_pharmacy(loaded, loaded.latitude, loaded.longitude)


# ---------------------------------------------------------------------------
# Owner Inventory Management
# ---------------------------------------------------------------------------


@router.get("/api/owner/pharmacies/{pharmacy_id}/inventory", response_model=list[OwnerInventoryItemOut])
def get_owner_inventory(
    pharmacy_id: int,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[OwnerInventoryItemOut]:
    """List inventory entries with reorder thresholds and low-stock flags for an owned pharmacy."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    rows = (
        db.execute(
            select(PharmacyInventory)
            .where(PharmacyInventory.pharmacy_id == pharmacy.id)
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )
    output: list[OwnerInventoryItemOut] = []
    for inv in sorted(rows, key=lambda r: (r.medicine.name if r.medicine else "")):
        med = inv.medicine
        if not med:
            continue
        output.append(
            OwnerInventoryItemOut(
                inventory_id=inv.id,
                pharmacy_id=pharmacy.id,
                medicine_id=med.id,
                medicine_name=med.name,
                generic_name=med.generic_name,
                brand=med.brand,
                strength=med.strength,
                form=med.form,
                category=med.category,
                pack_size=med.pack_size,
                requires_prescription=med.requires_prescription,
                prescription_notice=PRESCRIPTION_NOTICE if med.requires_prescription else None,
                approximate_quantity=inv.approximate_quantity,
                approximate_stock_label=format_approximate_stock(
                    inv.approximate_quantity, inv.availability_status
                ),
                availability_status=inv.availability_status,
                unit_price=inv.unit_price,
                is_demo_data=inv.is_demo_data,
                stock_disclaimer=DEMO_STOCK_DISCLAIMER,
                reorder_threshold=inv.reorder_threshold,
                storage_zone=inv.storage_zone,
                batch_number=inv.batch_number,
                expiry_date=inv.expiry_date,
                requires_cold_chain=med.requires_cold_chain,
                is_low_stock_alert=inv.approximate_quantity <= inv.reorder_threshold,
            )
        )
    return output


@router.post("/api/owner/pharmacies/{pharmacy_id}/inventory", response_model=OwnerInventoryItemOut, status_code=status.HTTP_201_CREATED)
def upsert_owner_inventory(
    pharmacy_id: int,
    payload: OwnerInventoryUpsertRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> OwnerInventoryItemOut:
    """Create or update stock, pricing, and threshold for a medicine at an owned pharmacy."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)

    med: Medicine | None = None
    if payload.medicine_id is not None:
        med = db.execute(select(Medicine).where(Medicine.id == payload.medicine_id)).scalar_one_or_none()
        if not med:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found.")
    else:
        if not payload.medicine_name or not payload.medicine_name.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide either medicine_id or medicine_name.",
            )
        med = Medicine(
            name=payload.medicine_name.strip(),
            generic_name=payload.generic_name.strip() if payload.generic_name else None,
            brand=(payload.brand or "Generic").strip(),
            strength=(payload.strength or "Standard").strip(),
            form=(payload.form or "Tablet").strip(),
            category=(payload.category or "General Medicine").strip(),
            pack_size=(payload.pack_size or "1 Strip").strip(),
            description=f"Added by {pharmacy.name}.",
            requires_prescription=payload.requires_prescription,
            requires_cold_chain=payload.requires_cold_chain,
            storage_temp_min_c=2.0 if payload.requires_cold_chain else None,
            storage_temp_max_c=8.0 if payload.requires_cold_chain else None,
            is_demo_data=False,
        )
        db.add(med)
        db.flush()

    inv = db.execute(
        select(PharmacyInventory).where(
            PharmacyInventory.pharmacy_id == pharmacy.id,
            PharmacyInventory.medicine_id == med.id,
        )
    ).scalar_one_or_none()

    status_label = compute_availability_status(payload.approximate_quantity)
    now = datetime.now(timezone.utc)
    if inv is None:
        inv = PharmacyInventory(
            pharmacy_id=pharmacy.id,
            medicine_id=med.id,
            approximate_quantity=payload.approximate_quantity,
            availability_status=status_label,
            unit_price=payload.unit_price,
            reorder_threshold=payload.reorder_threshold,
            storage_zone=payload.storage_zone,
            batch_number=payload.batch_number.strip() if payload.batch_number else None,
            expiry_date=payload.expiry_date.strip() if payload.expiry_date else None,
            is_demo_data=False,
            last_updated_at=now,
        )
        db.add(inv)
    else:
        inv.approximate_quantity = payload.approximate_quantity
        inv.availability_status = status_label
        inv.unit_price = payload.unit_price
        inv.reorder_threshold = payload.reorder_threshold
        inv.storage_zone = payload.storage_zone
        if payload.batch_number is not None:
            inv.batch_number = payload.batch_number.strip() or None
        if payload.expiry_date is not None:
            inv.expiry_date = payload.expiry_date.strip() or None
        inv.last_updated_at = now

    db.commit()
    db.refresh(inv)
    return OwnerInventoryItemOut(
        inventory_id=inv.id,
        pharmacy_id=pharmacy.id,
        medicine_id=med.id,
        medicine_name=med.name,
        generic_name=med.generic_name,
        brand=med.brand,
        strength=med.strength,
        form=med.form,
        category=med.category,
        pack_size=med.pack_size,
        requires_prescription=med.requires_prescription,
        prescription_notice=PRESCRIPTION_NOTICE if med.requires_prescription else None,
        approximate_quantity=inv.approximate_quantity,
        approximate_stock_label=format_approximate_stock(
            inv.approximate_quantity, inv.availability_status
        ),
        availability_status=inv.availability_status,
        unit_price=inv.unit_price,
        is_demo_data=inv.is_demo_data,
        stock_disclaimer=DEMO_STOCK_DISCLAIMER,
        reorder_threshold=inv.reorder_threshold,
        storage_zone=inv.storage_zone,
        batch_number=inv.batch_number,
        expiry_date=inv.expiry_date,
        requires_cold_chain=med.requires_cold_chain,
        is_low_stock_alert=inv.approximate_quantity <= inv.reorder_threshold,
    )


@router.get("/api/owner/pharmacies/{pharmacy_id}/inventory/export")
def export_owner_inventory(
    pharmacy_id: int,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> Response:
    """Export an owned pharmacy inventory as a CSV report."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    rows = (
        db.execute(
            select(PharmacyInventory)
            .where(PharmacyInventory.pharmacy_id == pharmacy.id)
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "medicine_name",
        "brand",
        "strength",
        "form",
        "category",
        "quantity",
        "unit_price",
        "reorder_threshold",
        "availability",
        "storage_zone",
        "batch_number",
        "expiry_date",
        "low_stock",
    ])
    for inv in sorted(rows, key=lambda r: (r.medicine.name if r.medicine else "")):
        med = inv.medicine
        if not med:
            continue
        writer.writerow([
            med.name,
            med.brand,
            med.strength,
            med.form,
            med.category,
            inv.approximate_quantity,
            str(inv.unit_price),
            inv.reorder_threshold,
            inv.availability_status,
            inv.storage_zone or "",
            inv.batch_number or "",
            inv.expiry_date or "",
            inv.approximate_quantity <= inv.reorder_threshold,
        ])

    filename = f"{pharmacy.name.lower().replace(' ', '-')}-inventory.csv"
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/api/owner/pharmacies/{pharmacy_id}/inventory/import")
def import_owner_inventory_csv(
    pharmacy_id: int,
    payload: BulkInventoryCsvRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Bulk upsert medicines and stock levels from CSV content."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    reader = csv.DictReader(io.StringIO(payload.csv_content.strip()))
    if not reader.fieldnames:
        raise HTTPException(status_code=422, detail="CSV header row is required.")

    imported = 0
    errors: list[str] = []
    now = datetime.now(timezone.utc)

    for idx, row in enumerate(reader, start=2):
        med_name = (row.get("medicine_name") or "").strip()
        if not med_name:
            errors.append(f"Row {idx}: missing medicine_name.")
            continue

        try:
            qty = max(0, int(row.get("quantity") or row.get("approximate_quantity") or 0))
            price = Decimal(str(row.get("unit_price") or "0").strip())
            threshold = max(0, int(row.get("reorder_threshold") or 10))
        except Exception:
            errors.append(f"Row {idx}: invalid numeric quantity, price, or threshold.")
            continue

        brand = (row.get("brand") or "Generic").strip()
        strength = (row.get("strength") or "Standard").strip()
        form = (row.get("form") or "Tablet").strip()
        category = (row.get("category") or "General Medicine").strip()
        storage_zone = (row.get("storage_zone") or "Main Shelf").strip()
        batch_number = (row.get("batch_number") or "").strip() or None
        expiry_date = (row.get("expiry_date") or "").strip() or None
        requires_rx = str(row.get("requires_prescription") or "").strip().lower() in ("1", "true", "yes")

        med = db.execute(
            select(Medicine).where(
                Medicine.name.ilike(med_name),
                Medicine.strength.ilike(strength),
            )
        ).scalar_one_or_none()

        if med is None:
            med = Medicine(
                name=med_name,
                brand=brand,
                strength=strength,
                form=form,
                category=category,
                pack_size="1 Strip",
                description=f"Imported via CSV by {pharmacy.name}.",
                requires_prescription=requires_rx,
                requires_cold_chain=False,
                is_demo_data=False,
            )
            db.add(med)
            db.flush()

        inv = db.execute(
            select(PharmacyInventory).where(
                PharmacyInventory.pharmacy_id == pharmacy.id,
                PharmacyInventory.medicine_id == med.id,
            )
        ).scalar_one_or_none()

        status_label = compute_availability_status(qty)
        if inv is None:
            inv = PharmacyInventory(
                pharmacy_id=pharmacy.id,
                medicine_id=med.id,
                approximate_quantity=qty,
                availability_status=status_label,
                unit_price=price,
                reorder_threshold=threshold,
                storage_zone=storage_zone,
                batch_number=batch_number,
                expiry_date=expiry_date,
                is_demo_data=False,
                last_updated_at=now,
            )
            db.add(inv)
        else:
            inv.approximate_quantity = qty
            inv.availability_status = status_label
            inv.unit_price = price
            inv.reorder_threshold = threshold
            inv.storage_zone = storage_zone
            if batch_number:
                inv.batch_number = batch_number
            if expiry_date:
                inv.expiry_date = expiry_date
            inv.last_updated_at = now
        imported += 1

    record_audit_log(
        db=db,
        action="inventory.bulk_imported",
        entity_type="pharmacy",
        entity_id=pharmacy.id,
        summary=f"Bulk imported {imported} inventory item(s) for {pharmacy.name}",
        actor_user_id=current_user.id,
        actor_role=current_user.role,
    )
    db.commit()
    return {"imported_count": imported, "errors": errors}


@router.post("/api/owner/pharmacies/{pharmacy_id}/inventory/check-expiring")
def check_expiring_inventory(
    pharmacy_id: int,
    days: int = Query(default=30, ge=1, le=365),
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Scan owned pharmacy inventory for batches expiring within `days` and notify owner."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    cutoff = (datetime.now(timezone.utc) + timedelta(days=days)).strftime("%Y-%m-%d")
    rows = (
        db.execute(
            select(PharmacyInventory)
            .where(PharmacyInventory.pharmacy_id == pharmacy.id)
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )

    expiring = [
        {
            "inventory_id": r.id,
            "medicine_name": r.medicine.name if r.medicine else "Unknown",
            "batch_number": r.batch_number,
            "expiry_date": r.expiry_date,
            "quantity": r.approximate_quantity,
        }
        for r in rows
        if r.expiry_date and r.expiry_date.strip() <= cutoff
    ]

    if expiring and pharmacy.owner_user_id:
        create_notification(
            db=db,
            user_id=pharmacy.owner_user_id,
            title=f"Expiry Alert: {len(expiring)} batch(es) at {pharmacy.name}",
            message=f"{len(expiring)} product(s) expire within {days} days.",
            category="inventory",
            link_path="/owner?tab=inventory",
        )
        db.commit()

    return {"days": days, "expiring_count": len(expiring), "items": expiring}


@router.delete(
    "/api/owner/pharmacies/{pharmacy_id}/inventory/{inventory_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_owner_inventory(
    pharmacy_id: int,
    inventory_id: int,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> None:
    """Remove a medicine product from an owned pharmacy's inventory."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    inv = db.execute(
        select(PharmacyInventory).where(
            PharmacyInventory.id == inventory_id,
            PharmacyInventory.pharmacy_id == pharmacy.id,
        )
    ).scalar_one_or_none()
    if not inv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory item not found.",
        )
    db.delete(inv)
    db.commit()


@router.get("/api/owner/analytics", response_model=OwnerAnalyticsOut)
def get_owner_analytics(
    pharmacy_id: int = Query(..., gt=0),
    period: Literal["daily", "weekly", "monthly"] = Query(default="weekly"),
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> OwnerAnalyticsOut:
    """Return daily, weekly, or monthly sales & inventory analytics for an owned pharmacy."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    days = {"daily": 1, "weekly": 7, "monthly": 30}[period]
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    orders = (
        db.execute(
            select(Order)
            .where(Order.pharmacy_id == pharmacy.id, Order.created_at >= cutoff)
            .options(selectinload(Order.items))
        )
        .scalars()
        .all()
    )

    total_revenue = Decimal("0.00")
    delivered_orders = 0
    pending_orders = 0
    total_units = 0
    med_stats: dict[str, dict] = {}

    for o in orders:
        if o.status == "Delivered":
            delivered_orders += 1
        elif o.status != "Rejected":
            pending_orders += 1
        if o.status != "Rejected":
            total_revenue += o.total_amount
            for item in o.items:
                total_units += item.quantity
                entry = med_stats.setdefault(
                    item.medicine_name_snapshot,
                    {"medicine_name": item.medicine_name_snapshot, "units_sold": 0, "revenue": Decimal("0.00")},
                )
                entry["units_sold"] += item.quantity
                entry["revenue"] += item.line_total

    inv_rows = (
        db.execute(
            select(PharmacyInventory).where(PharmacyInventory.pharmacy_id == pharmacy.id)
        )
        .scalars()
        .all()
    )
    low_stock_items = sum(1 for r in inv_rows if r.approximate_quantity <= r.reorder_threshold)

    soon_cutoff = (now + timedelta(days=60)).strftime("%Y-%m-%d")
    expiring_soon = sum(
        1 for r in inv_rows if r.expiry_date and r.expiry_date.strip() <= soon_cutoff
    )

    top_meds = sorted(med_stats.values(), key=lambda m: (-m["units_sold"], m["medicine_name"]))[:6]
    return OwnerAnalyticsOut(
        pharmacy_id=pharmacy.id,
        pharmacy_name=pharmacy.name,
        period=period,
        total_orders=len(orders),
        delivered_orders=delivered_orders,
        pending_orders=pending_orders,
        total_revenue=total_revenue.quantize(Decimal("0.01")),
        total_units_sold=total_units,
        low_stock_items=low_stock_items,
        expiring_soon_items=expiring_soon,
        top_medicines=[OwnerAnalyticsTopMedicineOut(**m) for m in top_meds],
    )


# ---------------------------------------------------------------------------
# Owner Order Fulfillment & Rx Verification
# ---------------------------------------------------------------------------


@router.get("/api/owner/orders", response_model=list[OrderOut])
def list_owner_orders(
    pharmacy_id: int | None = Query(default=None),
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    """List incoming orders for the owner's pharmacies."""
    stmt = (
        select(Order)
        .join(Pharmacy, Order.pharmacy_id == Pharmacy.id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
        .order_by(Order.created_at.desc())
    )
    if current_user.role != "admin":
        stmt = stmt.where(Pharmacy.owner_user_id == current_user.id)
    if pharmacy_id is not None:
        stmt = stmt.where(Order.pharmacy_id == pharmacy_id)

    orders = db.execute(stmt).scalars().all()
    return [_to_order_out(o) for o in orders]


@router.patch("/api/owner/orders/{order_id}/status", response_model=OrderOut)
def update_owner_order_status(
    order_id: int,
    payload: OwnerOrderStatusUpdateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Advance an order stage, assign a delivery rider/ETA, or reject with auto-refund marker."""
    order = db.execute(
        select(Order)
        .where(Order.id == order_id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.customer),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
    ).scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    _owner_pharmacy_or_admin(db, current_user, order.pharmacy_id)

    order.status = payload.status
    order.updated_at = datetime.now(timezone.utc)

    if payload.delivery_partner_name is not None:
        order.delivery_partner_name = payload.delivery_partner_name.strip() or None
    if payload.delivery_partner_phone is not None:
        order.delivery_partner_phone = payload.delivery_partner_phone.strip() or None
    if payload.delivery_partner_lat is not None:
        order.delivery_partner_lat = payload.delivery_partner_lat
    if payload.delivery_partner_lng is not None:
        order.delivery_partner_lng = payload.delivery_partner_lng
    if payload.estimated_delivery_minutes is not None:
        order.estimated_delivery_minutes = payload.estimated_delivery_minutes

    if payload.status == "Rejected":
        order.rejection_reason = (
            payload.rejection_reason.strip() if payload.rejection_reason else "Rejected by pharmacist."
        )
        if order.payment_status == "paid":
            order.payment_status = "refunded"
    elif payload.status == "Delivered" and order.payment_method == "cod":
        order.payment_status = "paid"

    note_text = payload.note.strip() if payload.note else (
        f"Order updated to {payload.status} by {order.pharmacy.name}."
    )
    if payload.status == "Rejected" and order.rejection_reason:
        note_text = f"Rejected: {order.rejection_reason}"

    db.add(
        OrderStatusHistory(
            order_id=order.id,
            status=payload.status,
            note=note_text[:255],
            actor_role=current_user.role,
        )
    )

    if order.customer and order.customer.user_id:
        create_notification(
            db=db,
            user_id=order.customer.user_id,
            title=f"Order {order.order_number}: {payload.status}",
            message=note_text,
            category="order",
            link_path=f"/orders/{order.id}",
        )
        customer_user = db.execute(
            select(User).where(User.id == order.customer.user_id)
        ).scalar_one_or_none()
        if customer_user:
            try:
                send_email(
                    customer_user.email,
                    f"MEDVOX order {order.order_number}: {payload.status}",
                    f"{note_text}\nView your order: {get_settings().FRONTEND_BASE_URL}/orders/{order.id}",
                )
            except Exception:
                pass

    record_audit_log(
        db=db,
        action="order.status_changed",
        entity_type="order",
        entity_id=order.id,
        summary=f"Order {order.order_number} -> {payload.status}",
        actor_user_id=current_user.id,
        actor_role=current_user.role,
    )

    db.commit()
    refreshed = db.execute(
        select(Order)
        .where(Order.id == order.id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
    ).scalar_one()
    return _to_order_out(refreshed)


@router.patch("/api/owner/orders/{order_id}/location", response_model=OrderOut)
def update_rider_location(
    order_id: int,
    payload: RiderLocationUpdateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Update live delivery rider GPS coordinates and ETA for an order."""
    order = db.execute(
        select(Order)
        .where(Order.id == order_id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
    ).scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    _owner_pharmacy_or_admin(db, current_user, order.pharmacy_id)
    order.delivery_partner_lat = payload.latitude
    order.delivery_partner_lng = payload.longitude
    if payload.estimated_delivery_minutes is not None:
        order.estimated_delivery_minutes = payload.estimated_delivery_minutes
    order.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(order)
    return _to_order_out(order)


# ---------------------------------------------------------------------------
# Owner Medicine Requests Management
# ---------------------------------------------------------------------------


@router.get("/api/owner/medicine-requests", response_model=list[MedicineRequestOut])
def list_owner_medicine_requests(
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[MedicineRequestOut]:
    """List medicine requests targeted to the owner's pharmacies or towns."""
    stmt = (
        select(MedicineRequest)
        .options(selectinload(MedicineRequest.preferred_pharmacy))
        .order_by(MedicineRequest.created_at.desc())
    )
    if current_user.role != "admin":
        owned = (
            db.execute(select(Pharmacy).where(Pharmacy.owner_user_id == current_user.id))
            .scalars()
            .all()
        )
        owned_ids = [p.id for p in owned]
        owned_towns = [p.town.lower() for p in owned]
        all_reqs = db.execute(stmt).scalars().all()
        filtered = [
            r
            for r in all_reqs
            if (r.preferred_pharmacy_id in owned_ids)
            or (r.town and r.town.lower() in owned_towns)
        ]
        return [_to_request_out(r) for r in filtered]

    return [_to_request_out(r) for r in db.execute(stmt).scalars().all()]


@router.patch("/api/owner/medicine-requests/{request_id}", response_model=MedicineRequestOut)
def update_owner_medicine_request(
    request_id: int,
    payload: OwnerRequestStatusUpdateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> MedicineRequestOut:
    """Update status of a customer's unavailable medicine request and notify the customer."""
    req = db.execute(
        select(MedicineRequest)
        .where(MedicineRequest.id == request_id)
        .options(
            selectinload(MedicineRequest.preferred_pharmacy),
            selectinload(MedicineRequest.customer),
        )
    ).scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine request not found.")

    req.status = payload.status
    if payload.notes is not None:
        req.notes = payload.notes.strip() or req.notes
    req.updated_at = datetime.now(timezone.utc)

    if req.customer and req.customer.user_id:
        create_notification(
            db=db,
            user_id=req.customer.user_id,
            title=f"Request {req.request_code}: {payload.status}",
            message=f"{req.medicine_name} status updated to {payload.status}.",
            category="request",
            link_path="/dashboard",
        )

    db.commit()
    db.refresh(req)
    return _to_request_out(req)


# ---------------------------------------------------------------------------
# IoT Cold-Chain Temperature Monitoring
# ---------------------------------------------------------------------------


@router.get("/api/owner/iot/readings", response_model=list[IoTReadingOut])
def list_iot_readings(
    pharmacy_id: int = Query(..., gt=0),
    limit: int = Query(default=40, ge=1, le=200),
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[IoTReadingOut]:
    """List recent IoT cold-chain temperature telemetry readings for an owned pharmacy."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    rows = (
        db.execute(
            select(IoTTemperatureLog)
            .where(IoTTemperatureLog.pharmacy_id == pharmacy.id)
            .order_by(IoTTemperatureLog.recorded_at.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return [IoTReadingOut.model_validate(r) for r in rows]


@router.post("/api/owner/iot/readings", response_model=IoTReadingOut, status_code=status.HTTP_201_CREATED)
def ingest_iot_reading(
    payload: IoTReadingCreateRequest,
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> IoTReadingOut:
    """Ingest a cold-chain IoT temperature reading and trigger alert if out of range."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, payload.pharmacy_id)
    log = ingest_iot_temperature_reading(
        db=db,
        pharmacy=pharmacy,
        sensor_id=payload.sensor_id,
        storage_zone=payload.storage_zone,
        temperature_c=payload.temperature_c,
        humidity_pct=payload.humidity_pct,
    )
    return IoTReadingOut.model_validate(log)


@router.post("/api/iot/ingest", response_model=IoTReadingOut, status_code=status.HTTP_201_CREATED)
def ingest_hardware_iot_reading(
    payload: IoTReadingCreateRequest,
    x_iot_api_key: str | None = Header(default=None, alias="X-IoT-Api-Key"),
    db: Session = Depends(get_db),
) -> IoTReadingOut:
    """Device-authenticated IoT telemetry ingestion endpoint for ESP32 / cold-chain sensors."""
    expected_key = get_settings().IOT_INGEST_API_KEY
    if not x_iot_api_key or not expected_key or not hmac.compare_digest(x_iot_api_key, expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-IoT-Api-Key header.",
        )

    pharmacy = db.execute(select(Pharmacy).where(Pharmacy.id == payload.pharmacy_id)).scalar_one_or_none()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found.")

    log = ingest_iot_temperature_reading(
        db=db,
        pharmacy=pharmacy,
        sensor_id=payload.sensor_id,
        storage_zone=payload.storage_zone,
        temperature_c=payload.temperature_c,
        humidity_pct=payload.humidity_pct,
    )
    return IoTReadingOut.model_validate(log)


# ---------------------------------------------------------------------------
# AI Medicine Demand Forecasting
# ---------------------------------------------------------------------------


@router.post("/api/owner/forecast/run", response_model=list[DemandForecastItemOut])
def run_pharmacy_forecast(
    pharmacy_id: int = Query(..., gt=0),
    lookback_days: int = Query(default=30, ge=7, le=180),
    horizon_days: int = Query(default=14, ge=7, le=90),
    current_user: User = Depends(require_role("pharmacy_owner", "admin")),
    db: Session = Depends(get_db),
) -> list[DemandForecastItemOut]:
    """Compute AI demand forecasts and restock recommendations for an owned pharmacy."""
    pharmacy = _owner_pharmacy_or_admin(db, current_user, pharmacy_id)
    items = run_demand_forecast_for_pharmacy(
        db=db,
        pharmacy=pharmacy,
        lookback_days=lookback_days,
        horizon_days=horizon_days,
    )
    return [DemandForecastItemOut(**item) for item in items]
