"""Shared utility helpers for geospatial distances and stock classification."""

import math

# Approximate city-center coordinates used for demo locations and town distance calculations.
TOWN_REFERENCE_COORDS: dict[str, tuple[float, float]] = {
    "Chennai": (13.0827, 80.2707),
    "Coimbatore": (11.0168, 76.9558),
    "Madurai": (9.9252, 78.1198),
    "Tiruchirappalli": (10.7905, 78.7047),
    "Salem": (11.6643, 78.1460),
    "Ariyalur": (11.1401, 79.0786),
    "Chengalpattu": (12.6819, 79.9888),
    "Cuddalore": (11.7480, 79.7714),
    "Dharmapuri": (12.1211, 78.1582),
    "Dindigul": (10.3673, 77.9803),
    "Erode": (11.3410, 77.7172),
    "Kallakurichi": (11.7380, 78.9625),
    "Kanchipuram": (12.8342, 79.7036),
    "Kanyakumari": (8.0883, 77.5385),
    "Karur": (10.9601, 78.0766),
    "Krishnagiri": (12.5266, 78.2140),
    "Mayiladuthurai": (11.1039, 79.6550),
    "Nagapattinam": (10.7672, 79.8446),
    "Namakkal": (11.2189, 78.1674),
    "Nagercoil": (8.1790, 77.4339),
    "Nilgiris": (11.4102, 76.6950),
    "Perambalur": (11.2340, 78.8800),
    "Pudukkottai": (10.3833, 78.8000),
    "Ramanathapuram": (9.3716, 78.8305),
    "Ranipet": (12.9275, 79.3333),
    "Sivaganga": (9.8470, 78.4809),
    "Tenkasi": (8.9601, 77.3152),
    "Thanjavur": (10.7870, 79.1378),
    "Theni": (10.0104, 77.4768),
    "Thoothukudi": (8.7642, 78.1348),
    "Tirunelveli": (8.7139, 77.7567),
    "Tirupattur": (12.4950, 78.5678),
    "Tiruppur": (11.1085, 77.3411),
    "Tiruvallur": (13.1438, 79.9080),
    "Tiruvannamalai": (12.2253, 79.0747),
    "Tiruvarur": (10.7660, 79.6340),
    "Vellore": (12.9165, 79.1325),
    "Viluppuram": (11.9401, 79.4861),
    "Virudhunagar": (9.5680, 77.9624),
    "Ambur": (12.7914, 78.7165),
    "Hosur": (12.7409, 77.8253),
    "Karaikudi": (10.0731, 78.7800),
    "Kumbakonam": (10.9609, 79.3845),
    "Pollachi": (10.6590, 77.0082),
    "Rajapalayam": (9.4511, 77.5560),
    "Sivakasi": (9.4530, 77.8023),
    "Udhagamandalam": (11.4102, 76.6950),
}

DEFAULT_REFERENCE_COORDS: tuple[float, float] = TOWN_REFERENCE_COORDS["Chennai"]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance in kilometers between two coordinates."""
    earth_radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(earth_radius_km * c, 2)


def get_reference_coords(
    town: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
) -> tuple[float, float]:
    """Resolve coordinates from explicit user coords, town center, or default town."""
    if lat is not None and lng is not None:
        return (lat, lng)
    if town and town in TOWN_REFERENCE_COORDS:
        return TOWN_REFERENCE_COORDS[town]
    return DEFAULT_REFERENCE_COORDS


def compute_availability_status(quantity: int) -> str:
    """Classify inventory count into customer-friendly availability status."""
    if quantity <= 0:
        return "Unavailable"
    if quantity <= 10:
        return "Low Stock"
    return "Available"


def format_approximate_stock(quantity: int, status: str) -> str:
    """Return sample approximate stock label that avoids claiming real-time accuracy."""
    if status == "Unavailable" or quantity <= 0:
        return "Out of stock (sample data)"
    if status == "Low Stock":
        return f"Low stock (~{quantity} units, sample)"
    return f"In stock (~{quantity} units, sample)"
