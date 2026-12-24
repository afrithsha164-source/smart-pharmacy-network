"""Pydantic v2 request and response schemas with strict customer input validation."""

from datetime import datetime
from decimal import Decimal
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

PHONE_PATTERN = re.compile(r"^[+0-9][0-9\-\s()]{6,20}$")
PRESCRIPTION_NOTICE = (
    "Prescription-required medicine: dispensing is subject to pharmacist verification "
    "and applicable regulations."
)
DEMO_STOCK_DISCLAIMER = (
    "Sample demo inventory only — approximate availability is not real-time pharmacy stock."
)


def _clean_required_text(value: str, field_name: str, min_len: int = 2) -> str:
    cleaned = value.strip()
    if len(cleaned) < min_len:
        raise ValueError(f"{field_name} must be at least {min_len} characters.")
    return cleaned


def _validate_phone(value: str) -> str:
    cleaned = value.strip()
    if not PHONE_PATTERN.match(cleaned):
        raise ValueError("Please enter a valid phone number (7-20 digits/symbols).")
    digits = [ch for ch in cleaned if ch.isdigit()]
    if len(digits) < 7:
        raise ValueError("Phone number must contain at least 7 digits.")
    return cleaned


# ---------------------------------------------------------------------------
# Auth & Profile Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(..., min_length=7, max_length=30)
    password: str = Field(..., min_length=8, max_length=72)
    preferred_town: Optional[str] = Field(default="Chennai", max_length=100)

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        return _clean_required_text(v, "Full name", 2)

    @field_validator("phone")
    @classmethod
    def validate_phone_number(cls, v: str) -> str:
        return _validate_phone(v)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        if len(v.strip()) < 8:
            raise ValueError("Password must be at least 8 characters long.")
        if not any(c.isalpha() for c in v) or not any(c.isdigit() for c in v):
            raise ValueError("Password must include at least one letter and one number.")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=72)


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirmRequest(BaseModel):
    token: str = Field(..., min_length=20)
    password: str = Field(..., min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        if not any(c.isalpha() for c in v) or not any(c.isdigit() for c in v):
            raise ValueError("Password must include at least one letter and one number.")
        return v


class CustomerProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    email: EmailStr
    role: str
    full_name: str
    phone: str
    preferred_town: Optional[str] = None
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: CustomerProfileOut


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=7, max_length=30)
    preferred_town: Optional[str] = Field(default=None, max_length=100)

    @field_validator("full_name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        return _clean_required_text(v, "Full name", 2)

    @field_validator("phone")
    @classmethod
    def validate_phone_field(cls, v: str) -> str:
        return _validate_phone(v)


# ---------------------------------------------------------------------------
# Delivery Addresses
# ---------------------------------------------------------------------------


class DeliveryAddressBase(BaseModel):
    label: str = Field(..., min_length=2, max_length=60)
    recipient_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=7, max_length=30)
    street_address: str = Field(..., min_length=4, max_length=255)
    town: str = Field(..., min_length=2, max_length=100)
    landmark: Optional[str] = Field(default=None, max_length=160)
    postal_code: str = Field(..., min_length=3, max_length=20)
    is_default: bool = False

    @field_validator("label", "recipient_name", "street_address", "town", "postal_code")
    @classmethod
    def trim_non_empty(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Field cannot be blank.")
        return cleaned

    @field_validator("phone")
    @classmethod
    def validate_addr_phone(cls, v: str) -> str:
        return _validate_phone(v)


class DeliveryAddressCreate(DeliveryAddressBase):
    pass


class DeliveryAddressUpdate(DeliveryAddressBase):
    pass


class DeliveryAddressOut(DeliveryAddressBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_id: int
    created_at: datetime


# ---------------------------------------------------------------------------
# Pharmacies & Medicines
# ---------------------------------------------------------------------------


class PharmacySummaryOut(BaseModel):
    id: int
    name: str
    license_number: str
    town: str
    locality: str
    address_line: str
    postal_code: str
    phone: str
    email: str
    opening_hours: str
    latitude: float
    longitude: float
    supports_delivery: bool
    supports_pickup: bool
    delivery_fee: Decimal
    is_featured: bool
    is_verified: bool = True
    is_24_hours: bool = False
    is_demo_data: bool
    distance_km: float
    available_medicine_count: int = 0
    total_catalog_items: int = 0
    featured_medicines: list[str] = Field(default_factory=list)


class PharmacyInventoryItemOut(BaseModel):
    inventory_id: int
    pharmacy_id: int
    medicine_id: int
    medicine_name: str
    generic_name: Optional[str] = None
    brand: str
    strength: str
    form: str
    category: str
    pack_size: str
    requires_prescription: bool
    prescription_notice: Optional[str] = None
    approximate_quantity: int
    approximate_stock_label: str
    availability_status: str
    unit_price: Decimal
    is_demo_data: bool
    stock_disclaimer: str = DEMO_STOCK_DISCLAIMER


class PharmacyDetailOut(PharmacySummaryOut):
    inventory: list[PharmacyInventoryItemOut] = Field(default_factory=list)


class LiveNearbyPharmacyOut(BaseModel):
    id: str
    osm_id: str
    name: str
    address_line: str
    town: str
    phone: Optional[str] = None
    opening_hours: Optional[str] = None
    website: Optional[str] = None
    google_maps_uri: Optional[str] = None
    rating: Optional[float] = None
    user_rating_count: Optional[int] = None
    open_now: Optional[bool] = None
    dispensing: bool = False
    wheelchair_accessible: bool = False
    latitude: float
    longitude: float
    distance_km: float
    estimated_road_km: Optional[float] = None
    confidence_score: Optional[int] = None
    source: str = "openstreetmap"


class LiveNearbyResponse(BaseModel):
    latitude: float
    longitude: float
    radius_km: float
    location_label: Optional[str] = None
    google_places_enabled: bool = False
    live_status: str
    notice: Optional[str] = None
    network_pharmacies: list[PharmacySummaryOut] = Field(default_factory=list)
    live_pharmacies: list[LiveNearbyPharmacyOut] = Field(default_factory=list)


class GeocodePlaceOut(BaseModel):
    label: str
    sublabel: Optional[str] = None
    latitude: float
    longitude: float


class MedicinePharmacyOfferOut(BaseModel):
    inventory_id: int
    pharmacy_id: int
    pharmacy_name: str
    town: str
    locality: str
    address_line: str
    postal_code: str
    phone: str
    opening_hours: str
    latitude: float
    longitude: float
    distance_km: float
    supports_delivery: bool
    supports_pickup: bool
    delivery_fee: Decimal
    approximate_quantity: int
    approximate_stock_label: str
    availability_status: str
    unit_price: Decimal
    is_demo_data: bool


class MedicineSearchResultOut(BaseModel):
    id: int
    name: str
    generic_name: Optional[str] = None
    brand: str
    strength: str
    form: str
    category: str
    pack_size: str
    description: str
    requires_prescription: bool
    prescription_notice: Optional[str] = None
    overall_availability: Literal["Available", "Low Stock", "Unavailable"]
    is_demo_data: bool
    stock_disclaimer: str = DEMO_STOCK_DISCLAIMER
    pharmacies: list[MedicinePharmacyOfferOut] = Field(default_factory=list)


class MedicineSearchResponse(BaseModel):
    query: str
    total_matches: int
    has_available_stock: bool
    is_demo_data: bool = True
    stock_disclaimer: str = DEMO_STOCK_DISCLAIMER
    results: list[MedicineSearchResultOut]


# ---------------------------------------------------------------------------
# Medicine Requests
# ---------------------------------------------------------------------------


class MedicineRequestCreate(BaseModel):
    medicine_name: str = Field(..., min_length=2, max_length=160)
    brand: Optional[str] = Field(default=None, max_length=120)
    strength: Optional[str] = Field(default=None, max_length=60)
    form: Optional[str] = Field(default=None, max_length=60)
    quantity_requested: int = Field(..., gt=0, le=1000)
    preferred_pharmacy_id: Optional[int] = None
    town: Optional[str] = Field(default="Chennai", max_length=100)
    notes: Optional[str] = Field(default=None, max_length=600)

    @field_validator("medicine_name")
    @classmethod
    def validate_med_name(cls, v: str) -> str:
        return _clean_required_text(v, "Medicine name", 2)


class MedicineRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    request_code: str
    customer_id: int
    preferred_pharmacy_id: Optional[int] = None
    preferred_pharmacy_name: Optional[str] = None
    medicine_name: str
    brand: Optional[str] = None
    strength: Optional[str] = None
    form: Optional[str] = None
    quantity_requested: int
    town: Optional[str] = None
    notes: Optional[str] = None
    status: str
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Orders & Order Tracking
# ---------------------------------------------------------------------------


class OrderItemCreate(BaseModel):
    medicine_id: int = Field(..., gt=0)
    quantity: int = Field(..., gt=0, le=100)


class InlineDeliveryAddress(DeliveryAddressBase):
    save_address: bool = False


class OrderCreateRequest(BaseModel):
    pharmacy_id: int = Field(..., gt=0)
    fulfillment_type: Literal["home_delivery", "self_pickup"]
    delivery_address_id: Optional[int] = Field(default=None, gt=0)
    new_delivery_address: Optional[InlineDeliveryAddress] = None
    prescription_acknowledged: bool = False
    prescription_reference: Optional[str] = Field(default=None, max_length=120)
    prescription_file_name: Optional[str] = Field(default=None, max_length=255)
    prescription_document_data: Optional[str] = Field(default=None, max_length=1500000)
    payment_method: Literal["cod", "upi", "card"] = "cod"
    payment_reference: Optional[str] = Field(default=None, max_length=120)
    customer_notes: Optional[str] = Field(default=None, max_length=500)
    items: list[OrderItemCreate] = Field(..., min_length=1, max_length=20)

    @model_validator(mode="after")
    def validate_address_for_delivery(self) -> "OrderCreateRequest":
        if self.fulfillment_type == "home_delivery":
            if not self.delivery_address_id and not self.new_delivery_address:
                raise ValueError(
                    "Please select a saved delivery address or enter a delivery address for Home Delivery."
                )
        return self


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medicine_id: int
    medicine_name_snapshot: str
    brand_snapshot: str
    strength_snapshot: str
    form_snapshot: str
    requires_prescription: bool
    quantity: int
    unit_price: Decimal
    line_total: Decimal


class OrderStatusEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: str
    note: Optional[str] = None
    actor_role: str
    created_at: datetime


class OrderOut(BaseModel):
    id: int
    order_number: str
    customer_id: int
    pharmacy_id: int
    pharmacy_name: str
    pharmacy_address: str
    pharmacy_phone: str
    pharmacy_town: str
    fulfillment_type: str
    delivery_address_snapshot: Optional[str] = None
    status: str
    requires_pharmacist_verification: bool
    prescription_acknowledged: bool
    prescription_reference: Optional[str] = None
    prescription_file_name: Optional[str] = None
    prescription_document_data: Optional[str] = None
    prescription_notice: Optional[str] = None
    payment_method: str = "cod"
    payment_status: str = "pending"
    payment_reference: Optional[str] = None
    delivery_partner_name: Optional[str] = None
    delivery_partner_phone: Optional[str] = None
    delivery_partner_lat: Optional[float] = None
    delivery_partner_lng: Optional[float] = None
    estimated_delivery_minutes: Optional[int] = None
    rejection_reason: Optional[str] = None
    customer_notes: Optional[str] = None
    subtotal_amount: Decimal
    delivery_fee: Decimal
    total_amount: Decimal
    is_demo_data: bool
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemOut] = Field(default_factory=list)
    status_history: list[OrderStatusEventOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Notifications & Refill Reminders
# ---------------------------------------------------------------------------


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    message: str
    category: str
    link_path: Optional[str] = None
    is_read: bool
    created_at: datetime


class RefillReminderCreateRequest(BaseModel):
    medicine_name: str = Field(..., min_length=2, max_length=160)
    medicine_id: Optional[int] = Field(default=None, gt=0)
    pharmacy_id: Optional[int] = Field(default=None, gt=0)
    dosage_schedule: Optional[str] = Field(default=None, max_length=160)
    interval_days: int = Field(default=30, ge=1, le=365)


class RefillReminderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_id: int
    medicine_id: Optional[int] = None
    pharmacy_id: Optional[int] = None
    medicine_name: str
    dosage_schedule: Optional[str] = None
    interval_days: int
    next_refill_at: datetime
    is_active: bool
    created_at: datetime


# ---------------------------------------------------------------------------
# Portal Auth, Pharmacy Owner Operations, IoT & AI Demand Forecast
# ---------------------------------------------------------------------------


class PortalUserOut(BaseModel):
    id: int
    email: str
    role: str
    is_active: bool
    created_at: datetime
    owned_pharmacy_count: int = 0


class PortalTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: PortalUserOut


class OwnerPharmacyCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    license_number: str = Field(..., min_length=3, max_length=80)
    town: str = Field(..., min_length=2, max_length=100)
    locality: str = Field(..., min_length=2, max_length=120)
    address_line: str = Field(..., min_length=4, max_length=255)
    postal_code: str = Field(..., min_length=3, max_length=20)
    phone: str = Field(..., min_length=7, max_length=30)
    email: EmailStr
    opening_hours: str = Field(default="Daily 8:00 AM - 10:00 PM", max_length=120)
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    supports_delivery: bool = True
    supports_pickup: bool = True
    delivery_fee: Decimal = Field(default=Decimal("25.00"), ge=0, le=500)
    is_24_hours: bool = False


class OwnerPharmacyUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    town: Optional[str] = Field(default=None, min_length=2, max_length=100)
    locality: Optional[str] = Field(default=None, min_length=2, max_length=120)
    address_line: Optional[str] = Field(default=None, min_length=4, max_length=255)
    postal_code: Optional[str] = Field(default=None, min_length=3, max_length=20)
    phone: Optional[str] = Field(default=None, min_length=7, max_length=30)
    email: Optional[EmailStr] = None
    opening_hours: Optional[str] = Field(default=None, max_length=120)
    supports_delivery: Optional[bool] = None
    supports_pickup: Optional[bool] = None
    delivery_fee: Optional[Decimal] = Field(default=None, ge=0, le=500)
    is_24_hours: Optional[bool] = None


class PortalRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    pharmacy: Optional[OwnerPharmacyCreateRequest] = None


class OwnerInventoryUpsertRequest(BaseModel):
    medicine_id: Optional[int] = Field(default=None, gt=0)
    medicine_name: Optional[str] = Field(default=None, max_length=160)
    generic_name: Optional[str] = Field(default=None, max_length=160)
    brand: Optional[str] = Field(default=None, max_length=120)
    strength: Optional[str] = Field(default=None, max_length=60)
    form: Optional[str] = Field(default=None, max_length=60)
    category: Optional[str] = Field(default="General Medicine", max_length=80)
    pack_size: Optional[str] = Field(default="1 Strip", max_length=60)
    requires_prescription: bool = False
    requires_cold_chain: bool = False
    approximate_quantity: int = Field(..., ge=0, le=100000)
    unit_price: Decimal = Field(..., ge=0, le=100000)
    reorder_threshold: int = Field(default=10, ge=0, le=10000)
    storage_zone: Optional[str] = Field(default="Main Shelf", max_length=80)
    batch_number: Optional[str] = Field(default=None, max_length=64)
    expiry_date: Optional[str] = Field(default=None, max_length=32)


class OwnerInventoryItemOut(PharmacyInventoryItemOut):
    reorder_threshold: int = 10
    storage_zone: Optional[str] = None
    batch_number: Optional[str] = None
    expiry_date: Optional[str] = None
    requires_cold_chain: bool = False
    is_low_stock_alert: bool = False


class OwnerAnalyticsTopMedicineOut(BaseModel):
    medicine_name: str
    units_sold: int
    revenue: Decimal


class OwnerAnalyticsOut(BaseModel):
    pharmacy_id: int
    pharmacy_name: str
    period: Literal["daily", "weekly", "monthly"]
    total_orders: int
    delivered_orders: int
    pending_orders: int
    total_revenue: Decimal
    total_units_sold: int
    low_stock_items: int
    expiring_soon_items: int
    top_medicines: list[OwnerAnalyticsTopMedicineOut] = Field(default_factory=list)


class OwnerOrderStatusUpdateRequest(BaseModel):
    status: Literal[
        "Order Placed",
        "Pharmacy Verification",
        "Accepted",
        "Preparing",
        "Out for Delivery",
        "Delivered",
        "Rejected",
    ]
    note: Optional[str] = Field(default=None, max_length=255)
    delivery_partner_name: Optional[str] = Field(default=None, max_length=120)
    delivery_partner_phone: Optional[str] = Field(default=None, max_length=30)
    delivery_partner_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    delivery_partner_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    estimated_delivery_minutes: Optional[int] = Field(default=None, ge=1, le=1440)
    rejection_reason: Optional[str] = Field(default=None, max_length=255)


class RiderLocationUpdateRequest(BaseModel):
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    estimated_delivery_minutes: Optional[int] = Field(default=None, ge=1, le=1440)


class OwnerRequestStatusUpdateRequest(BaseModel):
    status: Literal["Submitted", "Reviewing", "Sourcing", "Available", "Fulfilled", "Cancelled"]
    notes: Optional[str] = Field(default=None, max_length=600)


class IoTReadingCreateRequest(BaseModel):
    pharmacy_id: int = Field(..., gt=0)
    sensor_id: str = Field(..., min_length=2, max_length=80)
    storage_zone: str = Field(..., min_length=2, max_length=80)
    temperature_c: float = Field(..., ge=-50, le=80)
    humidity_pct: Optional[float] = Field(default=None, ge=0, le=100)


class IoTReadingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pharmacy_id: int
    sensor_id: str
    storage_zone: str
    temperature_c: float
    humidity_pct: Optional[float] = None
    is_within_range: bool
    recorded_at: datetime


class DemandForecastItemOut(BaseModel):
    medicine_id: int
    medicine_name: str
    brand: str
    strength: str
    current_stock: int
    reorder_threshold: int
    historical_units_ordered: int
    unmet_request_count: int
    predicted_demand_units: float
    recommended_restock_units: int
    urgency: str
    model_version: str


class AdminPharmacyVerifyRequest(BaseModel):
    is_verified: bool
    is_active: bool = True
    is_featured: Optional[bool] = None
    note: Optional[str] = Field(default=None, max_length=255)


class AdminOverviewOut(BaseModel):
    total_users: int
    total_customers: int
    total_owners: int
    total_pharmacies: int
    verified_pharmacies: int
    pending_verification_pharmacies: int
    total_orders: int
    active_orders: int
    total_medicine_requests: int
    cold_chain_alerts: int


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_user_id: Optional[int] = None
    actor_role: str
    action: str
    entity_type: str
    entity_id: Optional[str] = None
    summary: str
    created_at: datetime


class BulkInventoryCsvRequest(BaseModel):
    csv_content: str = Field(..., min_length=5, max_length=1000000)
