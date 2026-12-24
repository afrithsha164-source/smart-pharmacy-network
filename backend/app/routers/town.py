"""Town-level centralized pharmacy network, medicine availability, and demand analytics API."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Medicine, MedicineRequest, Pharmacy, PharmacyInventory
from app.routers.medicines import search_medicines
from app.routers.pharmacies import _summarize_pharmacy

router = APIRouter(prefix="/api/town", tags=["Town Dashboard"])


@router.get("/overview")
def get_town_dashboard_overview(
    town: Optional[str] = Query(default=None, description="Town filter or 'all'"),
    q: Optional[str] = Query(default=None, description="Search pharmacies in town"),
    medicine_q: Optional[str] = Query(default=None, description="Search medicine availability across town"),
    db: Session = Depends(get_db),
) -> dict:
    """Return town-level pharmacies, medicine availability matches, and demand analytics."""
    stmt = (
        select(Pharmacy)
        .where(Pharmacy.is_active.is_(True))
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
        .order_by(Pharmacy.name.asc())
    )
    if town and town.lower() != "all":
        stmt = stmt.where(Pharmacy.town.ilike(town.strip()))

    pharmacies = db.execute(stmt).scalars().all()
    if q and q.strip():
        needle = q.strip().lower()
        pharmacies = [
            p
            for p in pharmacies
            if needle in p.name.lower()
            or needle in p.locality.lower()
            or needle in p.address_line.lower()
        ]

    pharmacy_summaries = [_summarize_pharmacy(p, p.latitude, p.longitude).model_dump() for p in pharmacies]

    # Medicine availability across town
    medicine_results = []
    if medicine_q and medicine_q.strip():
        med_search = search_medicines(
            q=medicine_q.strip(),
            town=None if (not town or town.lower() == "all") else town.strip(),
            availability="all",
            form=None,
            prescription="all",
            max_distance_km=None,
            open_24_7=False,
            lat=None,
            lng=None,
            db=db,
        )
        medicine_results = [r.model_dump() for r in med_search.results]

    # Town-level demand analytics from MedicineRequest records
    req_stmt = select(MedicineRequest).order_by(MedicineRequest.created_at.desc())
    if town and town.lower() != "all":
        req_stmt = req_stmt.where(MedicineRequest.town.ilike(town.strip()))
    requests_rows = db.execute(req_stmt).scalars().all()

    freq_map: dict[str, dict] = {}
    for req in requests_rows:
        key = req.medicine_name.strip().lower()
        entry = freq_map.setdefault(
            key,
            {
                "medicine_name": req.medicine_name.strip(),
                "request_count": 0,
                "total_quantity": 0,
                "latest_status": req.status,
            },
        )
        entry["request_count"] += 1
        entry["total_quantity"] += req.quantity_requested

    frequently_requested = sorted(
        freq_map.values(), key=lambda x: (-x["request_count"], -x["total_quantity"])
    )[:10]

    total_catalog_medicines = db.execute(select(Medicine.id)).scalars().all()
    verified_count = sum(1 for p in pharmacies if p.is_verified)
    delivery_count = sum(1 for p in pharmacies if p.supports_delivery)
    total_stocked_skus = sum(p["available_medicine_count"] for p in pharmacy_summaries)

    return {
        "town": town or "all",
        "stats": {
            "registered_pharmacies": len(pharmacy_summaries),
            "verified_pharmacies": verified_count,
            "delivery_enabled_pharmacies": delivery_count,
            "total_available_listings": total_stocked_skus,
            "catalog_medicines": len(total_catalog_medicines),
            "total_requests": len(requests_rows),
        },
        "pharmacies": pharmacy_summaries,
        "medicine_results": medicine_results,
        "frequently_requested_medicines": frequently_requested,
    }
