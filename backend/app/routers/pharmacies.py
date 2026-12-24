"""Nearby pharmacy listing, town filtering, and pharmacy-specific inventory endpoints."""

from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.rate_limit import rate_limit
from app.config import get_settings
from app.database import get_db
from app.models import Pharmacy, PharmacyInventory
from app.schemas import (
    DEMO_STOCK_DISCLAIMER,
    PRESCRIPTION_NOTICE,
    GeocodePlaceOut,
    LiveNearbyPharmacyOut,
    LiveNearbyResponse,
    PharmacyDetailOut,
    PharmacyInventoryItemOut,
    PharmacySummaryOut,
)
from app.services.live_pharmacies import (
    fetch_live_nearby_pharmacies,
    forward_geocode_places,
    reverse_geocode_location,
)
from app.utils import (
    TOWN_REFERENCE_COORDS,
    format_approximate_stock,
    get_reference_coords,
    haversine_km,
)

router = APIRouter(prefix="/api/pharmacies", tags=["Pharmacies"])


def _summarize_pharmacy(pharmacy: Pharmacy, ref_lat: float, ref_lng: float) -> PharmacySummaryOut:
    available_entries = [
        inv
        for inv in pharmacy.inventory_items
        if inv.availability_status in ("Available", "Low Stock") and inv.medicine is not None
    ]
    available_entries.sort(key=lambda inv: inv.medicine.name)
    preview_names = [
        f"{inv.medicine.name} ({inv.medicine.strength})" for inv in available_entries[:4]
    ]

    return PharmacySummaryOut(
        id=pharmacy.id,
        name=pharmacy.name,
        license_number=pharmacy.license_number,
        town=pharmacy.town,
        locality=pharmacy.locality,
        address_line=pharmacy.address_line,
        postal_code=pharmacy.postal_code,
        phone=pharmacy.phone,
        email=pharmacy.email,
        opening_hours=pharmacy.opening_hours,
        latitude=pharmacy.latitude,
        longitude=pharmacy.longitude,
        supports_delivery=pharmacy.supports_delivery,
        supports_pickup=pharmacy.supports_pickup,
        delivery_fee=pharmacy.delivery_fee,
        is_featured=pharmacy.is_featured,
        is_verified=pharmacy.is_verified,
        is_24_hours=pharmacy.is_24_hours,
        is_demo_data=pharmacy.is_demo_data,
        distance_km=haversine_km(ref_lat, ref_lng, pharmacy.latitude, pharmacy.longitude),
        available_medicine_count=len(available_entries),
        total_catalog_items=len(pharmacy.inventory_items),
        featured_medicines=preview_names,
    )


@router.get("/towns")
def list_towns(db: Session = Depends(get_db)) -> list[dict]:
    """List local towns present in the pharmacy network along with placeholder centers."""
    pharmacies = db.execute(select(Pharmacy).where(Pharmacy.is_active.is_(True))).scalars().all()
    counts: dict[str, int] = {}
    for p in pharmacies:
        counts[p.town] = counts.get(p.town, 0) + 1

    return [
        {
            "town": town_name,
            "pharmacy_count": count,
            "reference_lat": TOWN_REFERENCE_COORDS.get(town_name, (13.0827, 80.2707))[0],
            "reference_lng": TOWN_REFERENCE_COORDS.get(town_name, (13.0827, 80.2707))[1],
        }
        for town_name, count in sorted(counts.items())
    ]


@router.get("", response_model=list[PharmacySummaryOut])
def list_pharmacies(
    town: Optional[str] = Query(default=None, description="Filter by Tamil Nadu city"),
    q: Optional[str] = Query(default=None, description="Search pharmacy name or address"),
    medicine_q: Optional[str] = Query(
        default=None, description="Filter pharmacies having a matching medicine available"
    ),
    has_available_stock: bool = Query(default=False),
    featured_only: bool = Query(default=False),
    open_24_7: bool = Query(default=False),
    max_distance_km: Optional[float] = Query(default=None, gt=0, le=200),
    lat: Optional[float] = Query(default=None, ge=-90, le=90),
    lng: Optional[float] = Query(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
) -> list[PharmacySummaryOut]:
    """List pharmacies filtered by town/location and medicine availability."""
    ref_lat, ref_lng = get_reference_coords(town=town, lat=lat, lng=lng)

    stmt = (
        select(Pharmacy)
        .where(Pharmacy.is_active.is_(True))
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
    )

    if town and town.lower() != "all":
        stmt = stmt.where(Pharmacy.town.ilike(town.strip()))

    if featured_only:
        stmt = stmt.where(Pharmacy.is_featured.is_(True))

    if open_24_7:
        stmt = stmt.where(
            or_(
                Pharmacy.is_24_hours.is_(True),
                Pharmacy.opening_hours.ilike("%24%"),
            )
        )

    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Pharmacy.name.ilike(like),
                Pharmacy.locality.ilike(like),
                Pharmacy.address_line.ilike(like),
                Pharmacy.town.ilike(like),
            )
        )

    pharmacies = db.execute(stmt).scalars().all()
    summaries: list[PharmacySummaryOut] = []

    med_term = medicine_q.strip().lower() if medicine_q and medicine_q.strip() else None

    for pharmacy in pharmacies:
        if med_term:
            has_matching_med = any(
                inv.availability_status in ("Available", "Low Stock")
                and inv.medicine is not None
                and (
                    med_term in inv.medicine.name.lower()
                    or (inv.medicine.generic_name and med_term in inv.medicine.generic_name.lower())
                    or med_term in inv.medicine.brand.lower()
                )
                for inv in pharmacy.inventory_items
            )
            if not has_matching_med:
                continue

        summary = _summarize_pharmacy(pharmacy, ref_lat, ref_lng)
        if has_available_stock and summary.available_medicine_count == 0:
            continue
        if max_distance_km is not None and summary.distance_km > max_distance_km:
            continue

        summaries.append(summary)

    summaries.sort(key=lambda p: (p.distance_km, p.name))
    return summaries


@router.get("/live-nearby", response_model=LiveNearbyResponse)
def list_live_nearby_pharmacies(
    lat: float = Query(..., ge=-90, le=90, description="Current user latitude"),
    lng: float = Query(..., ge=-180, le=180, description="Current user longitude"),
    radius_km: float = Query(default=10.0, gt=0, le=50, description="Search radius in km"),
    q: Optional[str] = Query(default=None, description="Filter by pharmacy name or address"),
    medicine_q: Optional[str] = Query(
        default=None, description="Filter network pharmacies having a matching medicine"
    ),
    has_available_stock: bool = Query(default=False),
    open_24_7: bool = Query(default=False),
    include_live: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> LiveNearbyResponse:
    """Detect real-time nearby pharmacies within `radius_km` of the user's current location."""
    network_pharmacies = list_pharmacies(
        town=None,
        q=q,
        medicine_q=medicine_q,
        has_available_stock=has_available_stock,
        featured_only=False,
        open_24_7=open_24_7,
        max_distance_km=radius_km,
        lat=lat,
        lng=lng,
        db=db,
    )

    live_items: list[LiveNearbyPharmacyOut] = []
    live_status = "disabled"
    notice: Optional[str] = None
    location_label: Optional[str] = None

    if include_live:
        with ThreadPoolExecutor(max_workers=2) as pool:
            live_future = pool.submit(
                fetch_live_nearby_pharmacies, lat=lat, lng=lng, radius_km=radius_km
            )
            geo_future = pool.submit(reverse_geocode_location, lat, lng)
            raw_live, live_status, notice = live_future.result()
            location_label = geo_future.result()

        search_term = q.strip().lower() if q and q.strip() else None
        for item in raw_live:
            if search_term:
                haystack = f"{item['name']} {item['address_line']} {item['town']}".lower()
                if search_term not in haystack:
                    continue
            live_items.append(LiveNearbyPharmacyOut(**item))

    settings = get_settings()
    google_places_enabled = bool(
        settings.GOOGLE_PLACES_API_KEY and settings.GOOGLE_PLACES_API_KEY.strip()
    )

    return LiveNearbyResponse(
        latitude=lat,
        longitude=lng,
        radius_km=radius_km,
        location_label=location_label,
        google_places_enabled=google_places_enabled,
        live_status=live_status,
        notice=notice,
        network_pharmacies=network_pharmacies,
        live_pharmacies=live_items,
    )


@router.get("/geocode", response_model=list[GeocodePlaceOut], dependencies=[Depends(rate_limit("geocode", max_requests=60, window_seconds=60))])
def geocode_area(
    q: str = Query(..., min_length=2, max_length=120, description="Area, street, or pincode"),
    limit: int = Query(default=5, ge=1, le=10),
) -> list[GeocodePlaceOut]:
    """Resolve an area, neighborhood, or pincode into coordinates for radar calibration."""
    places = forward_geocode_places(q, limit=limit)
    return [GeocodePlaceOut(**place) for place in places]


@router.get("/{pharmacy_id}", response_model=PharmacyDetailOut)
def get_pharmacy_detail(
    pharmacy_id: int,
    lat: Optional[float] = Query(default=None, ge=-90, le=90),
    lng: Optional[float] = Query(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
) -> PharmacyDetailOut:
    """Get full details and separately identifiable inventory for a single pharmacy."""
    pharmacy = db.execute(
        select(Pharmacy)
        .where(Pharmacy.id == pharmacy_id, Pharmacy.is_active.is_(True))
        .options(selectinload(Pharmacy.inventory_items).selectinload(PharmacyInventory.medicine))
    ).scalar_one_or_none()

    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy not found.")

    ref_lat, ref_lng = get_reference_coords(town=pharmacy.town, lat=lat, lng=lng)
    summary = _summarize_pharmacy(pharmacy, ref_lat, ref_lng)

    inventory_out: list[PharmacyInventoryItemOut] = []
    for inv in sorted(
        pharmacy.inventory_items,
        key=lambda i: (
            0 if i.availability_status == "Available" else (1 if i.availability_status == "Low Stock" else 2),
            i.medicine.name if i.medicine else "",
        ),
    ):
        med = inv.medicine
        if not med:
            continue
        inventory_out.append(
            PharmacyInventoryItemOut(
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
            )
        )

    return PharmacyDetailOut(**summary.model_dump(), inventory=inventory_out)
