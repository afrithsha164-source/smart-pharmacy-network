"""SQLAlchemy ORM models for MEDVOX.

Shared schema for Phase 1 (Customer Website) and Phase 2 (Pharmacy Owner Dashboard,
AI Demand Prediction, and IoT Cold-Chain Temperature Monitoring).
"""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


ORDER_STATUS_STEPS = (
    "Order Placed",
    "Pharmacy Verification",
    "Accepted",
    "Preparing",
    "Out for Delivery",
    "Delivered",
)


class User(Base):
    """Unified authentication identity supporting customer, pharmacy_owner, and admin roles."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="customer")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    customer_profile: Mapped[Optional["Customer"]] = relationship(
        "Customer", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    owned_pharmacies: Mapped[list["Pharmacy"]] = relationship("Pharmacy", back_populates="owner_user")


class Customer(Base):
    """Customer profile tied 1:1 with a User account."""

    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    preferred_town: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    user: Mapped["User"] = relationship("User", back_populates="customer_profile")
    delivery_addresses: Mapped[list["DeliveryAddress"]] = relationship(
        "DeliveryAddress", back_populates="customer", cascade="all, delete-orphan"
    )
    medicine_requests: Mapped[list["MedicineRequest"]] = relationship(
        "MedicineRequest", back_populates="customer", cascade="all, delete-orphan"
    )
    orders: Mapped[list["Order"]] = relationship(
        "Order", back_populates="customer", cascade="all, delete-orphan"
    )


class Pharmacy(Base):
    """Local town pharmacy branch with coordinates and Phase 2 owner reference."""

    __tablename__ = "pharmacies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    license_number: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    town: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    locality: Mapped[str] = mapped_column(String(120), nullable=False)
    address_line: Mapped[str] = mapped_column(String(255), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    opening_hours: Mapped[str] = mapped_column(String(120), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    supports_delivery: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    supports_pickup: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    delivery_fee: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("2.50"))
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_24_hours: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    owner_user: Mapped[Optional["User"]] = relationship("User", back_populates="owned_pharmacies")
    inventory_items: Mapped[list["PharmacyInventory"]] = relationship(
        "PharmacyInventory", back_populates="pharmacy", cascade="all, delete-orphan"
    )
    orders: Mapped[list["Order"]] = relationship("Order", back_populates="pharmacy")
    temperature_logs: Mapped[list["IoTTemperatureLog"]] = relationship(
        "IoTTemperatureLog", back_populates="pharmacy", cascade="all, delete-orphan"
    )


class Medicine(Base):
    """Canonical medicine catalog entry with regulatory & storage metadata."""

    __tablename__ = "medicines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    generic_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    brand: Mapped[str] = mapped_column(String(120), nullable=False)
    strength: Mapped[str] = mapped_column(String(60), nullable=False)
    form: Mapped[str] = mapped_column(String(60), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    pack_size: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    requires_prescription: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_cold_chain: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    storage_temp_min_c: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    storage_temp_max_c: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    inventory_entries: Mapped[list["PharmacyInventory"]] = relationship(
        "PharmacyInventory", back_populates="medicine", cascade="all, delete-orphan"
    )


class PharmacyInventory(Base):
    """Separately identifiable per-pharmacy medicine stock and pricing."""

    __tablename__ = "pharmacy_inventory"
    __table_args__ = (
        UniqueConstraint("pharmacy_id", "medicine_id", name="uq_pharmacy_medicine"),
        CheckConstraint("approximate_quantity >= 0", name="ck_inventory_qty_nonneg"),
        CheckConstraint("unit_price >= 0", name="ck_inventory_price_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    pharmacy_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=False, index=True
    )
    medicine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("medicines.id", ondelete="CASCADE"), nullable=False, index=True
    )
    approximate_quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    availability_status: Mapped[str] = mapped_column(String(32), nullable=False, default="Unavailable")
    unit_price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    reorder_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    storage_zone: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    batch_number: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    expiry_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    pharmacy: Mapped["Pharmacy"] = relationship("Pharmacy", back_populates="inventory_items")
    medicine: Mapped["Medicine"] = relationship("Medicine", back_populates="inventory_entries")


class DeliveryAddress(Base):
    """Saved customer delivery address."""

    __tablename__ = "delivery_addresses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    customer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    label: Mapped[str] = mapped_column(String(60), nullable=False)
    recipient_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    street_address: Mapped[str] = mapped_column(String(255), nullable=False)
    town: Mapped[str] = mapped_column(String(100), nullable=False)
    landmark: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    postal_code: Mapped[str] = mapped_column(String(20), nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    customer: Mapped["Customer"] = relationship("Customer", back_populates="delivery_addresses")


class MedicineRequest(Base):
    """Customer request for an unavailable medicine."""

    __tablename__ = "medicine_requests"
    __table_args__ = (CheckConstraint("quantity_requested > 0", name="ck_request_qty_pos"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    request_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    customer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    preferred_pharmacy_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="SET NULL"), nullable=True
    )
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    brand: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    strength: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    form: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    quantity_requested: Mapped[int] = mapped_column(Integer, nullable=False)
    town: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="Submitted")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    customer: Mapped["Customer"] = relationship("Customer", back_populates="medicine_requests")
    preferred_pharmacy: Mapped[Optional["Pharmacy"]] = relationship("Pharmacy")


class Order(Base):
    """Customer order strictly linked to a single selected pharmacy."""

    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint("subtotal_amount >= 0", name="ck_order_subtotal_nonneg"),
        CheckConstraint("delivery_fee >= 0", name="ck_order_fee_nonneg"),
        CheckConstraint("total_amount >= 0", name="ck_order_total_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    customer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pharmacy_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    delivery_address_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("delivery_addresses.id", ondelete="SET NULL"), nullable=True
    )
    fulfillment_type: Mapped[str] = mapped_column(String(32), nullable=False)
    delivery_address_snapshot: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="Order Placed", index=True)
    requires_pharmacist_verification: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    prescription_acknowledged: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    prescription_reference: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    prescription_file_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    prescription_document_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payment_method: Mapped[str] = mapped_column(String(24), nullable=False, default="cod")
    payment_status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending")
    payment_reference: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    delivery_partner_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    delivery_partner_phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    delivery_partner_lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    delivery_partner_lng: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    estimated_delivery_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    customer_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    subtotal_amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    delivery_fee: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    is_demo_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    customer: Mapped["Customer"] = relationship("Customer", back_populates="orders")
    pharmacy: Mapped["Pharmacy"] = relationship("Pharmacy", back_populates="orders")
    items: Mapped[list["OrderItem"]] = relationship(
        "OrderItem", back_populates="order", cascade="all, delete-orphan"
    )
    status_history: Mapped[list["OrderStatusHistory"]] = relationship(
        "OrderStatusHistory",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="OrderStatusHistory.created_at",
    )


class OrderItem(Base):
    """Line item inside a customer order."""

    __tablename__ = "order_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_order_item_qty_pos"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    medicine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("medicines.id", ondelete="RESTRICT"), nullable=False
    )
    inventory_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("pharmacy_inventory.id", ondelete="SET NULL"), nullable=True
    )
    medicine_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    brand_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    strength_snapshot: Mapped[str] = mapped_column(String(60), nullable=False)
    form_snapshot: Mapped[str] = mapped_column(String(60), nullable=False)
    requires_prescription: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    line_total: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)

    order: Mapped["Order"] = relationship("Order", back_populates="items")


class OrderStatusHistory(Base):
    """Audit trail of each transition across the 6 order tracking stages."""

    __tablename__ = "order_status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    actor_role: Mapped[str] = mapped_column(String(32), nullable=False, default="system")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    order: Mapped["Order"] = relationship("Order", back_populates="status_history")


# ---------------------------------------------------------------------------
# Phase 2 Future Architecture Readiness (Dormant Schema Structures)
# ---------------------------------------------------------------------------


class IoTTemperatureLog(Base):
    """Schema placeholder for Phase 2 cold-chain IoT temperature monitoring."""

    __tablename__ = "iot_temperature_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pharmacy_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sensor_id: Mapped[str] = mapped_column(String(80), nullable=False)
    storage_zone: Mapped[str] = mapped_column(String(80), nullable=False)
    temperature_c: Mapped[float] = mapped_column(Float, nullable=False)
    humidity_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_within_range: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    pharmacy: Mapped["Pharmacy"] = relationship("Pharmacy", back_populates="temperature_logs")


class DemandForecastRecord(Base):
    """Schema placeholder for Phase 2 AI demand prediction pipelines."""

    __tablename__ = "demand_forecast_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pharmacy_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="CASCADE"), nullable=True
    )
    medicine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("medicines.id", ondelete="CASCADE"), nullable=False
    )
    town: Mapped[str] = mapped_column(String(100), nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    historical_units_ordered: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unmet_request_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    predicted_demand_units: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    model_version: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Notification(Base):
    """Real-time notification center entry for customers, pharmacy owners, and admins."""

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False, default="system")
    link_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class RefillReminder(Base):
    """Recurring medicine refill schedule configured by a customer."""

    __tablename__ = "refill_reminders"
    __table_args__ = (CheckConstraint("interval_days > 0", name="ck_refill_interval_pos"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    customer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    medicine_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("medicines.id", ondelete="SET NULL"), nullable=True
    )
    pharmacy_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("pharmacies.id", ondelete="SET NULL"), nullable=True
    )
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    dosage_schedule: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    interval_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    next_refill_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    customer: Mapped["Customer"] = relationship("Customer")
    pharmacy: Mapped[Optional["Pharmacy"]] = relationship("Pharmacy")


class AuditLog(Base):
    """Immutable audit log recording key operational and governance actions."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    actor_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    actor_role: Mapped[str] = mapped_column(String(32), nullable=False, default="system")
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False)
    entity_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    summary: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
