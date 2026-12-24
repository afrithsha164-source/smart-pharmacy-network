"""Customer unavailable-medicine request submission and status tracking routes."""

from datetime import datetime, timezone
import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Customer, MedicineRequest, Pharmacy
from app.schemas import MedicineRequestCreate, MedicineRequestOut
from app.security import get_current_customer
from app.services.phase2_services import create_notification

router = APIRouter(prefix="/api/medicine-requests", tags=["Medicine Requests"])


def _to_request_out(req: MedicineRequest) -> MedicineRequestOut:
    return MedicineRequestOut(
        id=req.id,
        request_code=req.request_code,
        customer_id=req.customer_id,
        preferred_pharmacy_id=req.preferred_pharmacy_id,
        preferred_pharmacy_name=req.preferred_pharmacy.name if req.preferred_pharmacy else None,
        medicine_name=req.medicine_name,
        brand=req.brand,
        strength=req.strength,
        form=req.form,
        quantity_requested=req.quantity_requested,
        town=req.town,
        notes=req.notes,
        status=req.status,
        created_at=req.created_at,
        updated_at=req.updated_at,
    )


@router.get("", response_model=list[MedicineRequestOut])
def list_my_medicine_requests(
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[MedicineRequestOut]:
    """List medicine requests submitted by the authenticated customer."""
    requests = (
        db.execute(
            select(MedicineRequest)
            .where(MedicineRequest.customer_id == customer.id)
            .options(selectinload(MedicineRequest.preferred_pharmacy))
            .order_by(MedicineRequest.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [_to_request_out(req) for req in requests]


@router.post("", response_model=MedicineRequestOut, status_code=status.HTTP_201_CREATED)
def submit_medicine_request(
    payload: MedicineRequestCreate,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> MedicineRequestOut:
    """Submit a request for an unavailable medicine and save it for pharmacy review."""
    if payload.preferred_pharmacy_id is not None:
        pharmacy = db.execute(
            select(Pharmacy).where(
                Pharmacy.id == payload.preferred_pharmacy_id,
                Pharmacy.is_active.is_(True),
            )
        ).scalar_one_or_none()
        if not pharmacy:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected preferred pharmacy was not found.",
            )

    year = datetime.now(timezone.utc).year
    suffix = secrets.token_hex(3).upper()
    request_code = f"REQ-{year}-{suffix}"

    med_request = MedicineRequest(
        request_code=request_code,
        customer_id=customer.id,
        preferred_pharmacy_id=payload.preferred_pharmacy_id,
        medicine_name=payload.medicine_name,
        brand=payload.brand.strip() if payload.brand else None,
        strength=payload.strength.strip() if payload.strength else None,
        form=payload.form.strip() if payload.form else None,
        quantity_requested=payload.quantity_requested,
        town=payload.town.strip() if payload.town else customer.preferred_town,
        notes=payload.notes.strip() if payload.notes else None,
        status="Submitted",
    )
    db.add(med_request)
    db.flush()

    # Notify preferred pharmacy owner or town pharmacy owners
    notified_user_ids: set[int] = set()
    if payload.preferred_pharmacy_id is not None:
        pref = db.execute(
            select(Pharmacy).where(Pharmacy.id == payload.preferred_pharmacy_id)
        ).scalar_one_or_none()
        if pref and pref.owner_user_id:
            notified_user_ids.add(pref.owner_user_id)
    elif med_request.town:
        town_pharmacies = (
            db.execute(
                select(Pharmacy).where(
                    Pharmacy.is_active.is_(True),
                    Pharmacy.town.ilike(med_request.town),
                    Pharmacy.owner_user_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        for p in town_pharmacies:
            if p.owner_user_id:
                notified_user_ids.add(p.owner_user_id)

    for uid in notified_user_ids:
        create_notification(
            db=db,
            user_id=uid,
            title=f"New Medicine Request: {med_request.medicine_name}",
            message=f"Qty {med_request.quantity_requested} requested in {med_request.town or 'your area'}.",
            category="request",
            link_path="/owner?tab=requests",
        )

    db.commit()

    created = db.execute(
        select(MedicineRequest)
        .where(MedicineRequest.id == med_request.id)
        .options(selectinload(MedicineRequest.preferred_pharmacy))
    ).scalar_one()
    return _to_request_out(created)
