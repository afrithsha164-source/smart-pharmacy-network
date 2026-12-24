"""Real-time nearby pharmacy discovery and geocoding via Google Places, Overpass, Nominatim, and Photon."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import logging
import math
import time
from typing import Any

import httpx

from app.config import get_settings
from app.utils import haversine_km

logger = logging.getLogger(__name__)

OVERPASS_ENDPOINTS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
)
GOOGLE_PLACES_NEARBY_URL = "https://places.googleapis.com/v1/places:searchNearby"
GOOGLE_PLACES_TEXT_URL = "https://places.googleapis.com/v1/places:searchText"
NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
PHOTON_SEARCH_URL = "https://photon.komoot.io/api/"

CACHE_TTL_SECONDS = 180.0
GEOCODE_CACHE_TTL_SECONDS = 600.0
REQUEST_TIMEOUT_SECONDS = 4.5
USER_AGENT = "MEDVOX-SmartPharmacyNetwork/1.0 (nearby-pharmacy-discovery)"

_LIVE_CACHE: dict[tuple[float, float, float, bool], tuple[float, list[dict[str, Any]], str]] = {}
_REVERSE_GEOCODE_CACHE: dict[tuple[float, float], tuple[float, str]] = {}
_FORWARD_GEOCODE_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def _bounding_box(lat: float, lng: float, radius_km: float) -> tuple[float, float, float, float]:
    """Return (south, west, north, east) degrees for a circle of `radius_km`."""
    lat_delta = radius_km / 111.32
    cos_lat = max(0.1, math.cos(math.radians(lat)))
    lng_delta = radius_km / (111.32 * cos_lat)
    return (
        max(-89.9, lat - lat_delta),
        max(-179.9, lng - lng_delta),
        min(89.9, lat + lat_delta),
        min(179.9, lng + lng_delta),
    )


def _build_address(tags: dict[str, Any]) -> str:
    """Build a human-readable address string from OpenStreetMap tags."""
    if tags.get("addr:full"):
        return str(tags["addr:full"]).strip()

    parts: list[str] = []
    house = tags.get("addr:housenumber")
    street = tags.get("addr:street")
    if house and street:
        parts.append(f"{house} {street}")
    elif street:
        parts.append(str(street))

    for key in (
        "addr:place",
        "addr:hamlet",
        "addr:neighbourhood",
        "addr:suburb",
        "addr:locality",
        "addr:village",
        "addr:subdistrict",
        "addr:city",
        "addr:town",
    ):
        val = tags.get(key)
        if val and str(val).strip() not in parts:
            parts.append(str(val).strip())

    if tags.get("addr:postcode"):
        parts.append(str(tags["addr:postcode"]).strip())

    if parts:
        return ", ".join(parts)
    if tags.get("operator"):
        return f"Operated by {tags['operator']}"
    return "Address details not listed on OpenStreetMap"


def _build_nominatim_address(item: dict[str, Any]) -> str:
    """Format a concise street/locality address from a Nominatim search result."""
    addr = item.get("address") or {}
    parts: list[str] = []
    for key in ("road", "neighbourhood", "suburb", "village", "town", "city"):
        val = addr.get(key)
        if val and str(val).strip() not in parts:
            parts.append(str(val).strip())
    if addr.get("postcode"):
        parts.append(str(addr["postcode"]).strip())
    if parts:
        return ", ".join(parts)
    display = str(item.get("display_name") or "").strip()
    if display:
        chunks = [c.strip() for c in display.split(",") if c.strip()]
        return ", ".join(chunks[1:5]) if len(chunks) > 1 else display
    return "Address details not listed on OpenStreetMap"


def _infer_osm_open_now(opening_hours: str | None) -> bool | None:
    """Infer open status for clear 24/7 tags; otherwise return None (unknown)."""
    if not opening_hours:
        return None
    normalized = opening_hours.strip().lower()
    if normalized in ("24/7", "mo-su 00:00-24:00", "24 hours"):
        return True
    return None


EXCLUDED_NON_PHARMACY_AMENITIES = frozenset(
    {
        "hospital",
        "clinic",
        "doctors",
        "dentist",
        "school",
        "college",
        "university",
        "blood_bank",
        "laboratory",
        "veterinary",
        "nursing_home",
    }
)


def _parse_overpass_elements(
    elements: list[dict[str, Any]],
    ref_lat: float,
    ref_lng: float,
    radius_km: float,
) -> list[dict[str, Any]]:
    """Normalize Overpass elements into sorted nearby pharmacy records."""
    seen_ids: set[str] = set()
    results: list[dict[str, Any]] = []

    for el in elements:
        el_type = el.get("type", "node")
        el_id = el.get("id")
        if el_id is None:
            continue
        osm_key = f"{el_type}/{el_id}"
        if osm_key in seen_ids:
            continue
        seen_ids.add(osm_key)

        tags = el.get("tags") or {}
        has_attached_pharmacy = (
            tags.get("pharmacy") == "yes" or tags.get("dispensing") == "yes"
        )
        if not has_attached_pharmacy:
            if tags.get("amenity") in EXCLUDED_NON_PHARMACY_AMENITIES:
                continue
            if tags.get("healthcare") in EXCLUDED_NON_PHARMACY_AMENITIES:
                continue
            if tags.get("building") in ("hospital", "school", "university", "college"):
                continue

        center = el.get("center") or {}
        lat = el.get("lat") if el.get("lat") is not None else center.get("lat")
        lng = el.get("lon") if el.get("lon") is not None else center.get("lon")
        if lat is None or lng is None:
            continue

        lat_f = float(lat)
        lng_f = float(lng)
        distance_km = haversine_km(ref_lat, ref_lng, lat_f, lng_f)
        if distance_km > radius_km:
            continue

        name = (
            tags.get("name")
            or tags.get("brand")
            or tags.get("operator")
            or "Local Pharmacy"
        )
        phone = (
            tags.get("phone")
            or tags.get("contact:phone")
            or tags.get("mobile")
            or tags.get("contact:mobile")
        )
        opening_hours = tags.get("opening_hours")
        website = tags.get("website") or tags.get("contact:website")
        town = tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:suburb") or "Nearby"
        open_now = _infer_osm_open_now(str(opening_hours) if opening_hours else None)
        addr_line = _build_address(tags)
        confidence = 65 + (15 if addr_line != "Address details not listed on OpenStreetMap" else 0) + (10 if phone else 0) + (10 if opening_hours else 0)

        results.append(
            {
                "id": f"osm-{el_type}-{el_id}",
                "osm_id": osm_key,
                "name": str(name).strip(),
                "address_line": addr_line,
                "town": str(town).strip(),
                "phone": str(phone).strip() if phone else None,
                "opening_hours": str(opening_hours).strip() if opening_hours else None,
                "website": str(website).strip() if website else None,
                "google_maps_uri": f"https://www.google.com/maps/search/?api=1&query={lat_f},{lng_f}",
                "rating": None,
                "user_rating_count": None,
                "open_now": open_now,
                "dispensing": tags.get("dispensing") == "yes",
                "wheelchair_accessible": tags.get("wheelchair") == "yes",
                "latitude": lat_f,
                "longitude": lng_f,
                "distance_km": distance_km,
                "estimated_road_km": round(distance_km * 1.28, 2),
                "confidence_score": min(100, confidence),
                "source": "openstreetmap",
            }
        )

    results.sort(key=lambda item: (item["distance_km"], item["name"]))
    return results


def _fetch_overpass_pharmacies(
    lat: float,
    lng: float,
    radius_km: float,
) -> tuple[list[dict[str, Any]], str | None]:
    """Query Overpass API using a fast bounding box for pharmacies and chemists."""
    south, west, north, east = _bounding_box(lat, lng, radius_km)
    overpass_ql = (
        f"[out:json][timeout:6][bbox:{south:.5f},{west:.5f},{north:.5f},{east:.5f}];"
        f"("
        f'nwr["amenity"="pharmacy"];'
        f'nwr["healthcare"="pharmacy"];'
        f'nwr["shop"="pharmacy"];'
        f'nwr["shop"="chemist"];'
        f'nwr["shop"="medical_supply"];'
        f'nwr["name"~"pharmacy|medical|medplus|apollo|chemist|pharma",i];'
        f");"
        f"out center tags;"
    )
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}

    last_err: str | None = None
    timeout = httpx.Timeout(REQUEST_TIMEOUT_SECONDS, connect=1.5)
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            with httpx.Client(timeout=timeout, headers=headers) as client:
                response = client.post(endpoint, data={"data": overpass_ql})
                response.raise_for_status()
                payload = response.json()
            elements = payload.get("elements") or []
            return _parse_overpass_elements(elements, lat, lng, radius_km), None
        except Exception as exc:  # noqa: BLE001
            last_err = str(exc)
            logger.warning("Overpass endpoint %s failed: %s", endpoint, exc)
    return [], last_err


def _fetch_nominatim_pharmacies(
    lat: float,
    lng: float,
    radius_km: float,
) -> list[dict[str, Any]]:
    """Fast fallback query via Nominatim + Photon within bounding box."""
    south, west, north, east = _bounding_box(lat, lng, radius_km)
    viewbox = f"{west:.5f},{north:.5f},{east:.5f},{south:.5f}"
    photon_bbox = f"{west:.5f},{south:.5f},{east:.5f},{north:.5f}"
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}

    results: list[dict[str, Any]] = []
    seen_osm: set[str] = set()
    nom_timeout = httpx.Timeout(3.0, connect=1.5)

    def _query_nominatim_tag(query_term: str) -> list[dict[str, Any]]:
        try:
            with httpx.Client(timeout=nom_timeout, headers=headers) as client:
                resp = client.get(
                    NOMINATIM_SEARCH_URL,
                    params={
                        "q": query_term,
                        "format": "jsonv2",
                        "limit": 40,
                        "bounded": 1,
                        "viewbox": viewbox,
                        "addressdetails": 1,
                        "extratags": 1,
                    },
                )
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:  # noqa: BLE001
            logger.debug("Nominatim search %s failed: %s", query_term, exc)
            return []

    def _query_photon(term: str) -> list[dict[str, Any]]:
        try:
            with httpx.Client(timeout=nom_timeout, headers=headers) as client:
                p_resp = client.get(
                    PHOTON_SEARCH_URL,
                    params={"q": term, "lat": lat, "lon": lng, "limit": 25, "bbox": photon_bbox},
                )
                p_resp.raise_for_status()
                return p_resp.json().get("features") or []
        except Exception as exc:  # noqa: BLE001
            logger.debug("Photon bbox search %s failed: %s", term, exc)
            return []

    with ThreadPoolExecutor(max_workers=6) as subpool:
        nom_futures = [
            subpool.submit(_query_nominatim_tag, term)
            for term in ("[amenity=pharmacy]", "[shop=medical_supply]", "[shop=chemist]")
        ]
        photon_futures = [
            subpool.submit(_query_photon, pterm)
            for pterm in ("pharmacy", "medicals", "apollo pharmacy", "medplus")
        ]

        for fut in nom_futures:
            for item in fut.result():
                osm_type = item.get("osm_type") or "node"
                osm_id_num = item.get("osm_id")
                if osm_id_num is None:
                    continue
                osm_key = f"{osm_type}/{osm_id_num}"
                if osm_key in seen_osm:
                    continue

                p_lat = item.get("lat")
                p_lng = item.get("lon")
                if p_lat is None or p_lng is None:
                    continue
                lat_f = float(p_lat)
                lng_f = float(p_lng)
                dist_km = haversine_km(lat, lng, lat_f, lng_f)
                if dist_km > radius_km:
                    continue

                seen_osm.add(osm_key)
                extra = item.get("extratags") or {}
                addr = item.get("address") or {}
                name = item.get("name") or extra.get("brand") or extra.get("operator") or "Local Pharmacy"
                phone = extra.get("phone") or extra.get("contact:phone") or extra.get("mobile")
                opening_hours = extra.get("opening_hours")
                website = extra.get("website") or extra.get("contact:website")
                town = addr.get("suburb") or addr.get("town") or addr.get("city") or "Nearby"

                results.append(
                    {
                        "id": f"osm-{osm_type}-{osm_id_num}",
                        "osm_id": osm_key,
                        "name": str(name).strip(),
                        "address_line": _build_nominatim_address(item),
                        "town": str(town).strip(),
                        "phone": str(phone).strip() if phone else None,
                        "opening_hours": str(opening_hours).strip() if opening_hours else None,
                        "website": str(website).strip() if website else None,
                        "google_maps_uri": f"https://www.google.com/maps/search/?api=1&query={lat_f},{lng_f}",
                        "rating": None,
                        "user_rating_count": None,
                        "open_now": _infer_osm_open_now(str(opening_hours) if opening_hours else None),
                        "dispensing": extra.get("dispensing") == "yes",
                        "wheelchair_accessible": extra.get("wheelchair") == "yes",
                        "latitude": lat_f,
                        "longitude": lng_f,
                        "distance_km": dist_km,
                        "source": "openstreetmap",
                    }
                )

        for pfut in photon_futures:
            for feat in pfut.result():
                props = feat.get("properties") or {}
                osm_val = str(props.get("osm_value") or "").lower()
                if osm_val in EXCLUDED_NON_PHARMACY_AMENITIES:
                    continue
                p_name = str(props.get("name") or "")
                is_pharmacy_type = osm_val in ("pharmacy", "chemist", "medical_supply")
                is_pharmacy_name = any(
                    kw in p_name.lower()
                    for kw in ("pharmacy", "medical", "medplus", "apollo", "chemist", "pharma")
                ) and props.get("osm_key") in ("amenity", "shop", "healthcare")
                if not (is_pharmacy_type or is_pharmacy_name):
                    continue
                coords = (feat.get("geometry") or {}).get("coordinates") or []
                if len(coords) < 2:
                    continue
                lng_f, lat_f = float(coords[0]), float(coords[1])
                dist_km = haversine_km(lat, lng, lat_f, lng_f)
                if dist_km > radius_km:
                    continue
                osm_type_map = {"N": "node", "W": "way", "R": "relation"}
                osm_type = osm_type_map.get(props.get("osm_type"), "node")
                osm_id_num = props.get("osm_id")
                if osm_id_num is None:
                    continue
                osm_key = f"{osm_type}/{osm_id_num}"
                if osm_key in seen_osm:
                    continue
                seen_osm.add(osm_key)
                addr_parts = [
                    props.get("street"),
                    props.get("locality") or props.get("district"),
                    props.get("city") or props.get("county"),
                ]
                address_line = ", ".join(str(p).strip() for p in addr_parts if p) or "Nearby location"
                results.append(
                    {
                        "id": f"osm-{osm_type}-{osm_id_num}",
                        "osm_id": osm_key,
                        "name": str(p_name or "Local Pharmacy").strip(),
                        "address_line": address_line,
                        "town": str(props.get("locality") or props.get("city") or "Nearby").strip(),
                        "phone": None,
                        "opening_hours": None,
                        "website": None,
                        "google_maps_uri": f"https://www.google.com/maps/search/?api=1&query={lat_f},{lng_f}",
                        "rating": None,
                        "user_rating_count": None,
                        "open_now": None,
                        "dispensing": False,
                        "wheelchair_accessible": False,
                        "latitude": lat_f,
                        "longitude": lng_f,
                        "distance_km": dist_km,
                        "source": "openstreetmap",
                    }
                )

    results.sort(key=lambda item: (item["distance_km"], item["name"]))
    return results


def _parse_google_place(place: dict[str, Any], lat: float, lng: float, radius_km: float) -> dict[str, Any] | None:
    loc = place.get("location") or {}
    p_lat = loc.get("latitude")
    p_lng = loc.get("longitude")
    if p_lat is None or p_lng is None:
        return None

    distance_km = haversine_km(lat, lng, float(p_lat), float(p_lng))
    if distance_km > radius_km:
        return None

    display_name = (place.get("displayName") or {}).get("text") or "Pharmacy"
    opening = place.get("regularOpeningHours") or {}
    weekday_desc = opening.get("weekdayDescriptions") or []
    hours_summary = (
        "24/7"
        if len(weekday_desc) == 7 and all("24 hours" in d for d in weekday_desc)
        else (weekday_desc[0] if weekday_desc else None)
    )
    return {
        "id": f"gmaps-{place.get('id')}",
        "osm_id": f"google/{place.get('id')}",
        "name": display_name.strip(),
        "address_line": place.get("formattedAddress") or "Address unavailable",
        "town": "Nearby",
        "phone": place.get("nationalPhoneNumber") or place.get("internationalPhoneNumber"),
        "opening_hours": hours_summary,
        "website": place.get("websiteUri"),
        "google_maps_uri": place.get("googleMapsUri")
        or f"https://www.google.com/maps/search/?api=1&query={p_lat},{p_lng}",
        "rating": place.get("rating"),
        "user_rating_count": place.get("userRatingCount"),
        "open_now": opening.get("openNow"),
        "dispensing": True,
        "wheelchair_accessible": False,
        "latitude": float(p_lat),
        "longitude": float(p_lng),
        "distance_km": distance_km,
        "estimated_road_km": round(distance_km * 1.28, 2),
        "confidence_score": 98,
        "source": "google_places",
    }


def _fetch_google_places_pharmacies(
    api_key: str,
    lat: float,
    lng: float,
    radius_km: float,
) -> list[dict[str, Any]]:
    """Query Google Places API (New) via searchNearby + searchText for up to 40 local pharmacies."""
    field_mask = (
        "places.id,places.displayName,places.formattedAddress,"
        "places.location,places.nationalPhoneNumber,places.internationalPhoneNumber,"
        "places.rating,places.userRatingCount,places.regularOpeningHours,"
        "places.googleMapsUri,places.websiteUri"
    )
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": field_mask,
    }
    radius_m = float(min(radius_km * 1000, 50000))
    nearby_body = {
        "includedTypes": ["pharmacy", "drugstore"],
        "maxResultCount": 20,
        "rankPreference": "DISTANCE",
        "locationRestriction": {
            "circle": {
                "center": {"latitude": lat, "longitude": lng},
                "radius": radius_m,
            }
        },
    }
    text_body = {
        "textQuery": "pharmacy medical store",
        "maxResultCount": 20,
        "locationBias": {
            "circle": {
                "center": {"latitude": lat, "longitude": lng},
                "radius": radius_m,
            }
        },
    }

    by_id: dict[str, dict[str, Any]] = {}
    with httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS, headers=headers) as client:
        response = client.post(GOOGLE_PLACES_NEARBY_URL, json=nearby_body)
        response.raise_for_status()
        for place in response.json().get("places") or []:
            parsed = _parse_google_place(place, lat, lng, radius_km)
            if parsed:
                by_id[parsed["osm_id"]] = parsed

        try:
            text_resp = client.post(GOOGLE_PLACES_TEXT_URL, json=text_body)
            text_resp.raise_for_status()
            for place in text_resp.json().get("places") or []:
                parsed = _parse_google_place(place, lat, lng, radius_km)
                if parsed and parsed["osm_id"] not in by_id:
                    by_id[parsed["osm_id"]] = parsed
        except Exception as exc:  # noqa: BLE001
            logger.debug("Google Places text supplement failed: %s", exc)

    results = list(by_id.values())
    results.sort(key=lambda item: (item["distance_km"], item["name"]))
    return results


def _normalize_pharmacy_name(name: str) -> str:
    """Normalize pharmacy name for cross-source deduplication."""
    cleaned = name.lower().strip()
    for suffix in ("pharmacy", "medicals", "medical", "chemist", "chemists", "store", "stores"):
        cleaned = cleaned.replace(suffix, "")
    return "".join(ch for ch in cleaned if ch.isalnum())


def _merge_pharmacy_sources(
    google_items: list[dict[str, Any]],
    overpass_items: list[dict[str, Any]],
    nominatim_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Merge Google Places, Overpass, and Nominatim/Photon pharmacies without duplicates."""
    osm_by_key: dict[str, dict[str, Any]] = {}
    for item in overpass_items:
        osm_by_key[item["osm_id"]] = item
    for item in nominatim_items:
        existing = osm_by_key.get(item["osm_id"])
        if existing is None:
            osm_by_key[item["osm_id"]] = item
        else:
            if (
                existing.get("address_line") == "Address details not listed on OpenStreetMap"
                and item.get("address_line")
                and item.get("address_line") != "Address details not listed on OpenStreetMap"
            ):
                existing["address_line"] = item["address_line"]
            if existing.get("town") == "Nearby" and item.get("town") and item.get("town") != "Nearby":
                existing["town"] = item["town"]

    osm_items = list(osm_by_key.values())
    merged = list(google_items)

    for osm in osm_items:
        osm_norm = _normalize_pharmacy_name(osm["name"])
        is_duplicate = False
        for existing in merged:
            dist_km = haversine_km(
                osm["latitude"], osm["longitude"], existing["latitude"], existing["longitude"]
            )
            ex_norm = _normalize_pharmacy_name(existing["name"])
            same_brand = (
                osm_norm
                and ex_norm
                and (osm_norm in ex_norm or ex_norm in osm_norm or osm_norm[:5] == ex_norm[:5])
            )
            if (dist_km <= 0.08 and same_brand) or dist_km <= 0.02:
                is_duplicate = True
                break
        if not is_duplicate:
            merged.append(osm)

    merged.sort(key=lambda item: (item["distance_km"], item["name"]))
    return merged


def reverse_geocode_location(lat: float, lng: float) -> str | None:
    """Resolve accurate street/neighborhood/city label for coordinates via Nominatim."""
    cache_key = (round(lat, 4), round(lng, 4))
    now = time.monotonic()
    cached = _REVERSE_GEOCODE_CACHE.get(cache_key)
    if cached and (now - cached[0]) < GEOCODE_CACHE_TTL_SECONDS:
        return cached[1]

    try:
        with httpx.Client(timeout=2.8, headers={"User-Agent": USER_AGENT}) as client:
            resp = client.get(
                NOMINATIM_REVERSE_URL,
                params={"format": "jsonv2", "lat": lat, "lon": lng, "zoom": 18},
            )
            resp.raise_for_status()
            data = resp.json()

        addr = data.get("address") or {}
        street = addr.get("road") or addr.get("residential")
        area = (
            addr.get("neighbourhood")
            or addr.get("suburb")
            or addr.get("village")
            or addr.get("town")
        )
        city = addr.get("city") or addr.get("state_district") or addr.get("county")
        parts: list[str] = []
        for val in (street, area, city, addr.get("state")):
            if val and str(val).strip() not in parts:
                parts.append(str(val).strip())
        label = ", ".join(parts[:3]) or data.get("display_name")
        if label:
            _REVERSE_GEOCODE_CACHE[cache_key] = (now, label)
            return label
    except Exception as exc:  # noqa: BLE001
        logger.debug("Reverse geocoding failed: %s", exc)

    return None


def forward_geocode_places(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Search localities, streets, or pincodes via Nominatim for instant radar calibration."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []

    cache_key = cleaned.lower()
    now = time.monotonic()
    cached = _FORWARD_GEOCODE_CACHE.get(cache_key)
    if cached and (now - cached[0]) < GEOCODE_CACHE_TTL_SECONDS:
        return cached[1][:limit]

    try:
        with httpx.Client(timeout=3.5, headers={"User-Agent": USER_AGENT}) as client:
            resp = client.get(
                NOMINATIM_SEARCH_URL,
                params={
                    "q": cleaned,
                    "format": "jsonv2",
                    "limit": limit,
                    "addressdetails": 1,
                    "countrycodes": "in",
                },
            )
            resp.raise_for_status()
            items = resp.json()
            if not items:
                resp = client.get(
                    NOMINATIM_SEARCH_URL,
                    params={
                        "q": cleaned,
                        "format": "jsonv2",
                        "limit": limit,
                        "addressdetails": 1,
                    },
                )
                resp.raise_for_status()
                items = resp.json()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Forward geocoding failed for %r: %s", cleaned, exc)
        return []

    places: list[dict[str, Any]] = []
    for item in items:
        lat = item.get("lat")
        lon = item.get("lon")
        if lat is None or lon is None:
            continue
        addr = item.get("address") or {}
        primary = (
            item.get("name")
            or addr.get("suburb")
            or addr.get("town")
            or addr.get("village")
            or addr.get("city")
            or cleaned
        )
        sub_parts: list[str] = []
        for k in ("suburb", "town", "city", "state_district", "state", "postcode"):
            val = addr.get(k)
            if val and str(val).strip() != str(primary).strip() and str(val).strip() not in sub_parts:
                sub_parts.append(str(val).strip())

        places.append(
            {
                "label": str(primary).strip(),
                "sublabel": ", ".join(sub_parts[:4]) or item.get("display_name"),
                "latitude": float(lat),
                "longitude": float(lon),
            }
        )

    _FORWARD_GEOCODE_CACHE[cache_key] = (now, places)
    return places[:limit]


def fetch_live_nearby_pharmacies(
    lat: float,
    lng: float,
    radius_km: float = 10.0,
) -> tuple[list[dict[str, Any]], str, str | None]:
    """
    Query Google Places (when configured), Overpass, and Nominatim/Photon in parallel
    for pharmacies within `radius_km` of (lat, lng).
    """
    settings = get_settings()
    has_google = bool(settings.GOOGLE_PLACES_API_KEY and settings.GOOGLE_PLACES_API_KEY.strip())
    cache_key = (round(lat, 3), round(lng, 3), round(radius_km, 1), has_google)
    now = time.monotonic()

    cached = _LIVE_CACHE.get(cache_key)
    if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
        recomputed = [
            {
                **item,
                "distance_km": haversine_km(lat, lng, item["latitude"], item["longitude"]),
            }
            for item in cached[1]
        ]
        recomputed = [item for item in recomputed if item["distance_km"] <= radius_km]
        recomputed.sort(key=lambda item: (item["distance_km"], item["name"]))
        return recomputed, "cached", None

    google_items: list[dict[str, Any]] = []
    google_error: str | None = None
    overpass_items: list[dict[str, Any]] = []
    overpass_error: str | None = None
    nominatim_items: list[dict[str, Any]] = []

    pool = ThreadPoolExecutor(max_workers=3)
    google_future = (
        pool.submit(
            _fetch_google_places_pharmacies,
            settings.GOOGLE_PLACES_API_KEY.strip(),
            lat,
            lng,
            radius_km,
        )
        if has_google
        else None
    )
    overpass_future = pool.submit(_fetch_overpass_pharmacies, lat, lng, radius_km)
    nominatim_future = pool.submit(_fetch_nominatim_pharmacies, lat, lng, radius_km)

    if google_future is not None:
        try:
            google_items = google_future.result(timeout=5.0)
        except Exception as exc:  # noqa: BLE001
            google_error = str(exc)
            logger.warning("Google Places Nearby lookup failed: %s", exc)

    try:
        nominatim_items = nominatim_future.result(timeout=4.5)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Nominatim fallback failed: %s", exc)

    overpass_wait = 2.8 if (google_items or nominatim_items) else 4.5
    try:
        overpass_items, overpass_error = overpass_future.result(timeout=overpass_wait)
    except Exception as exc:  # noqa: BLE001
        overpass_error = str(exc)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    if google_items or overpass_items or nominatim_items:
        merged = _merge_pharmacy_sources(google_items, overpass_items, nominatim_items)
        _LIVE_CACHE[cache_key] = (now, merged, "ok")
        notice = None
        if google_error:
            notice = "Google Places lookup failed; showing OpenStreetMap live data."
        return merged, "ok", notice

    if cached:
        return cached[1], "cached", "Showing recently cached live map results."

    return (
        [],
        "unavailable",
        f"Live pharmacy lookup is temporarily unreachable ({overpass_error or google_error or 'timeout'}).",
    )
