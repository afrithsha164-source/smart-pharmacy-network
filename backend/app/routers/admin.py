"""Admin Verification & Platform Governance endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import (
    AuditLog,
    Customer,
    IoTTemperatureLog,
    MedicineRequest,
    Order,
    Pharmacy,
    PharmacyInventory,
    User,
)
from app.routers.pharmacies import _summarize_pharmacy
from app.schemas import (
    AdminOverviewOut,
    AdminPharmacyVerifyRequest,
    AuditLogOut,
    PharmacySummaryOut,
    PortalUserOut,
)
from app.security import require_role
from app.services.phase2_services import create_notification, record_audit_log

router = APIRouter(prefix="/api/admin", tags=["Admin"])


@router.get("/overview", response_model=AdminOverviewOut)
def get_admin_overview(
    _: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> AdminOverviewOut:
    """Return platform-wide metrics for the admin governance dashboard."""
    total_users = db.execute(select(func.count(User.id))).scalar() or 0
    total_customers = db.execute(select(func.count(Customer.id))).scalar() or 0
    total_owners = (
        db.execute(select(func.count(User.id)).where(User.role == "pharmacy_owner")).scalar() or 0
    )
    total_pharmacies = db.execute(select(func.count(Pharmacy.id))).scalar() or 0
    verified_pharmacies = (
        db.execute(select(func.count(Pharmacy.id)).where(Pharmacy.is_verified.is_(True))).scalar() or 0
    )
    total_orders = db.execute(select(func.count(Order.id))).scalar() or 0
    active_orders = (
        db.execute(
            select(func.count(Order.id)).where(Order.status.notin_(("Delivered", "Rejected")))
        ).scalar()
        or 0
    )
    total_requests = db.execute(select(func.count(MedicineRequest.id))).scalar() or 0
    cold_chain_alerts = (
        db.execute(
            select(func.count(IoTTemperatureLog.id)).where(
                IoTTemperatureLog.is_within_range.is_(False)
            )
        ).scalar()
        or 0
    )
    return AdminOverviewOut(
        total_users=int(total_users),
        total_customers=int(total_customers),
        total_owners=int(total_owners),
        total_pharmacies=int(total_pharmacies),
        verified_pharmacies=int(verified_pharmacies),
        pending_verification_pharmacies=int(total_pharmacies - verified_pharmacies),
        total_orders=int(total_orders),
        active_orders=int(active_orders),
        total_medicine_requests=int(total_requests),
        cold_chain_alerts=int(cold_chain_alerts),
    )


@router.get("/pharmacies", response_model=list[PharmacySummaryOut])
def list_all_pharmacies_admin(
    _: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> list[PharmacySummaryOut]:
    """List every pharmacy branch (including inactive or pending verification)."""
    rows = (
        db.execute(
            select(Pharmacy)
            .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
            .order_by(Pharmacy.is_verified.asc(), Pharmacy.name.asc())
        )
        .scalars()
        .all()
    )
    return [_summarize_pharmacy(p, p.latitude, p.longitude) for p in rows]


@router.patch("/pharmacies/{pharmacy_id}/verify", response_model=PharmacySummaryOut)
def verify_pharmacy_admin(
    pharmacy_id: int,
    payload: AdminPharmacyVerifyRequest,
    current_admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> PharmacySummaryOut:
    """Approve/revoke pharmacy drug-license verification, active status, or featured flag."""
    pharmacy = db.execute(
        select(Pharmacy)
        .where(Pharmacy.id == pharmacy_id)
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
    ).scalar_one_or_none()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found.")

    pharmacy.is_verified = payload.is_verified
    pharmacy.is_active = payload.is_active
    if payload.is_featured is not None:
        pharmacy.is_featured = payload.is_featured

    if pharmacy.owner_user_id:
        status_msg = "Verified & Approved" if payload.is_verified else "Pending / Verification Revoked"
        create_notification(
            db=db,
            user_id=pharmacy.owner_user_id,
            title=f"{pharmacy.name}: {status_msg}",
            message=payload.note or f"Admin updated verification status to {status_msg}.",
            category="admin",
            link_path="/owner",
        )

    record_audit_log(
        db=db,
        action="pharmacy.verified" if payload.is_verified else "pharmacy.unverified",
        entity_type="pharmacy",
        entity_id=pharmacy.id,
        summary=f"{pharmacy.name} verification set to {payload.is_verified}",
        actor_user_id=current_admin.id,
        actor_role=current_admin.role,
    )

    db.commit()
    db.refresh(pharmacy)
    return _summarize_pharmacy(pharmacy, pharmacy.latitude, pharmacy.longitude)


@router.get("/users", response_model=list[PortalUserOut])
def list_users_admin(
    _: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> list[PortalUserOut]:
    """List platform accounts and owned pharmacy counts."""
    users = db.execute(select(User).order_by(User.created_at.desc())).scalars().all()
    counts_rows = db.execute(
        select(Pharmacy.owner_user_id, func.count(Pharmacy.id))
        .where(Pharmacy.owner_user_id.is_not(None))
        .group_by(Pharmacy.owner_user_id)
    ).all()
    count_map = {owner_id: int(cnt) for owner_id, cnt in counts_rows}
    return [
        PortalUserOut(
            id=u.id,
            email=u.email,
            role=u.role,
            is_active=u.is_active,
            created_at=u.created_at,
            owned_pharmacy_count=count_map.get(u.id, 0),
        )
        for u in users
    ]


@router.get("/audit-logs", response_model=list[AuditLogOut])
def list_audit_logs_admin(
    limit: int = 50,
    _: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    """Return recent immutable operational and governance audit logs."""
    rows = (
        db.execute(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(200, max(1, limit))))
        .scalars()
        .all()
    )
    return [AuditLogOut.model_validate(r) for r in rows]
