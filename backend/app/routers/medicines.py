"""Medicine search and catalog endpoints backed by separately identifiable pharmacy inventory."""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Medicine, PharmacyInventory
from app.schemas import (
    DEMO_STOCK_DISCLAIMER,
    MedicinePharmacyOfferOut,
    MedicineSearchResponse,
    MedicineSearchResultOut,
    PRESCRIPTION_NOTICE,
)
from app.utils import format_approximate_stock, get_reference_coords, haversine_km

router = APIRouter(prefix="/api/medicines", tags=["Medicines"])

AVAILABILITY_SORT_ORDER = {"Available": 0, "Low Stock": 1, "Unavailable": 2}


def _build_medicine_result(
    medicine: Medicine,
    ref_lat: float,
    ref_lng: float,
    town: Optional[str] = None,
    availability_filter: str = "all",
    max_distance_km: Optional[float] = None,
    open_24_7: bool = False,
) -> MedicineSearchResultOut:
    offers: list[MedicinePharmacyOfferOut] = []

    for inv in medicine.inventory_entries:
        pharmacy = inv.pharmacy
        if not pharmacy or not pharmacy.is_active:
            continue
        if town and town.lower() != "all" and pharmacy.town.lower() != town.lower():
            continue
        if availability_filter == "available_only" and inv.availability_status == "Unavailable":
            continue
        if open_24_7 and not (pharmacy.is_24_hours or "24" in (pharmacy.opening_hours or "").lower()):
            continue

        distance = haversine_km(ref_lat, ref_lng, pharmacy.latitude, pharmacy.longitude)
        if max_distance_km is not None and distance > max_distance_km:
            continue
        offers.append(
            MedicinePharmacyOfferOut(
                inventory_id=inv.id,
                pharmacy_id=pharmacy.id,
                pharmacy_name=pharmacy.name,
                town=pharmacy.town,
                locality=pharmacy.locality,
                address_line=pharmacy.address_line,
                postal_code=pharmacy.postal_code,
                phone=pharmacy.phone,
                opening_hours=pharmacy.opening_hours,
                latitude=pharmacy.latitude,
                longitude=pharmacy.longitude,
                distance_km=distance,
                supports_delivery=pharmacy.supports_delivery,
                supports_pickup=pharmacy.supports_pickup,
                delivery_fee=pharmacy.delivery_fee,
                approximate_quantity=inv.approximate_quantity,
                approximate_stock_label=format_approximate_stock(
                    inv.approximate_quantity, inv.availability_status
                ),
                availability_status=inv.availability_status,
                unit_price=inv.unit_price,
                is_demo_data=inv.is_demo_data,
            )
        )

    offers.sort(
        key=lambda o: (AVAILABILITY_SORT_ORDER.get(o.availability_status, 9), o.distance_km)
    )

    if any(o.availability_status == "Available" for o in offers):
        overall: Literal["Available", "Low Stock", "Unavailable"] = "Available"
    elif any(o.availability_status == "Low Stock" for o in offers):
        overall = "Low Stock"
    else:
        overall = "Unavailable"

    return MedicineSearchResultOut(
        id=medicine.id,
        name=medicine.name,
        generic_name=medicine.generic_name,
        brand=medicine.brand,
        strength=medicine.strength,
        form=medicine.form,
        category=medicine.category,
        pack_size=medicine.pack_size,
        description=medicine.description,
        requires_prescription=medicine.requires_prescription,
        prescription_notice=PRESCRIPTION_NOTICE if medicine.requires_prescription else None,
        overall_availability=overall,
        is_demo_data=medicine.is_demo_data,
        stock_disclaimer=DEMO_STOCK_DISCLAIMER,
        pharmacies=offers,
    )


@router.get("", response_model=MedicineSearchResponse)
def search_medicines(
    q: str = Query(default="", max_length=120, description="Search by medicine name or brand"),
    town: Optional[str] = Query(default=None, description="Optional town filter"),
    availability: Literal["all", "available_only"] = Query(default="all"),
    form: Optional[str] = Query(default=None, description="Optional dosage form filter"),
    prescription: Literal["all", "otc", "rx"] = Query(default="all"),
    max_distance_km: Optional[float] = Query(default=None, gt=0, le=200),
    open_24_7: bool = Query(default=False),
    lat: Optional[float] = Query(default=None, ge=-90, le=90),
    lng: Optional[float] = Query(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
) -> MedicineSearchResponse:
    """Search medicines without recommending any substitutions."""
    ref_lat, ref_lng = get_reference_coords(town=town, lat=lat, lng=lng)

    stmt = (
        select(Medicine)
        .options(selectinload(Medicine.inventory_entries).selectinload(PharmacyInventory.pharmacy))
        .order_by(Medicine.name.asc())
    )

    cleaned_query = q.strip()
    if cleaned_query:
        like_term = f"%{cleaned_query}%"
        stmt = stmt.where(
            or_(
                Medicine.name.ilike(like_term),
                Medicine.generic_name.ilike(like_term),
                Medicine.brand.ilike(like_term),
                Medicine.category.ilike(like_term),
            )
        )

    if form and form.lower() != "all":
        stmt = stmt.where(Medicine.form.ilike(form.strip()))

    if prescription == "otc":
        stmt = stmt.where(Medicine.requires_prescription.is_(False))
    elif prescription == "rx":
        stmt = stmt.where(Medicine.requires_prescription.is_(True))

    medicines = db.execute(stmt).scalars().all()
    results: list[MedicineSearchResultOut] = []

    for med in medicines:
        built = _build_medicine_result(
            med,
            ref_lat=ref_lat,
            ref_lng=ref_lng,
            town=town,
            availability_filter=availability,
            max_distance_km=max_distance_km,
            open_24_7=open_24_7,
        )
        if availability == "available_only" and built.overall_availability == "Unavailable":
            continue
        if max_distance_km is not None and not built.pharmacies:
            continue
        results.append(built)

    # Sort results with available stock ahead of unavailable catalog entries
    results.sort(key=lambda r: (AVAILABILITY_SORT_ORDER.get(r.overall_availability, 9), r.name))
    has_available_stock = any(r.overall_availability != "Unavailable" for r in results)

    return MedicineSearchResponse(
        query=cleaned_query,
        total_matches=len(results),
        has_available_stock=has_available_stock,
        is_demo_data=True,
        stock_disclaimer=DEMO_STOCK_DISCLAIMER,
        results=results,
    )


@router.get("/{medicine_id}", response_model=MedicineSearchResultOut)
def get_medicine_detail(
    medicine_id: int,
    town: Optional[str] = Query(default=None),
    lat: Optional[float] = Query(default=None, ge=-90, le=90),
    lng: Optional[float] = Query(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
) -> MedicineSearchResultOut:
    """Retrieve a single medicine and its availability across local pharmacies."""
    med = db.execute(
        select(Medicine)
        .where(Medicine.id == medicine_id)
        .options(selectinload(Medicine.inventory_entries).selectinload(PharmacyInventory.pharmacy))
    ).scalar_one_or_none()

    if not med:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine not found.")

    ref_lat, ref_lng = get_reference_coords(town=town, lat=lat, lng=lng)
    return _build_medicine_result(med, ref_lat=ref_lat, ref_lng=ref_lng, town=town)
