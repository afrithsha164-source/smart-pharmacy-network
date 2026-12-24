"""Customer order placement, history, and 6-stage order tracking routes."""

from datetime import datetime, timezone
from decimal import Decimal
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import (
    Customer,
    DeliveryAddress,
    Order,
    OrderItem,
    OrderStatusHistory,
    Pharmacy,
    PharmacyInventory,
)
from app.schemas import OrderCreateRequest, OrderOut, PRESCRIPTION_NOTICE
from app.security import get_current_customer
from app.services.phase2_services import create_notification
from app.utils import compute_availability_status

router = APIRouter(prefix="/api/orders", tags=["Orders"])


def _to_order_out(order: Order) -> OrderOut:
    return OrderOut(
        id=order.id,
        order_number=order.order_number,
        customer_id=order.customer_id,
        pharmacy_id=order.pharmacy_id,
        pharmacy_name=order.pharmacy.name,
        pharmacy_address=f"{order.pharmacy.address_line}, {order.pharmacy.town} {order.pharmacy.postal_code}",
        pharmacy_phone=order.pharmacy.phone,
        pharmacy_town=order.pharmacy.town,
        fulfillment_type=order.fulfillment_type,
        delivery_address_snapshot=order.delivery_address_snapshot,
        status=order.status,
        requires_pharmacist_verification=order.requires_pharmacist_verification,
        prescription_acknowledged=order.prescription_acknowledged,
        prescription_reference=order.prescription_reference,
        prescription_file_name=order.prescription_file_name,
        prescription_document_data=order.prescription_document_data,
        prescription_notice=PRESCRIPTION_NOTICE if order.requires_pharmacist_verification else None,
        payment_method=order.payment_method,
        payment_status=order.payment_status,
        payment_reference=order.payment_reference,
        delivery_partner_name=order.delivery_partner_name,
        delivery_partner_phone=order.delivery_partner_phone,
        delivery_partner_lat=order.delivery_partner_lat,
        delivery_partner_lng=order.delivery_partner_lng,
        estimated_delivery_minutes=order.estimated_delivery_minutes,
        rejection_reason=order.rejection_reason,
        customer_notes=order.customer_notes,
        subtotal_amount=order.subtotal_amount,
        delivery_fee=order.delivery_fee,
        total_amount=order.total_amount,
        is_demo_data=order.is_demo_data,
        created_at=order.created_at,
        updated_at=order.updated_at,
        items=order.items,
        status_history=order.status_history,
    )


def _format_address_snapshot(
    recipient_name: str,
    phone: str,
    street_address: str,
    town: str,
    postal_code: str,
    landmark: str | None = None,
) -> str:
    base = f"{recipient_name} ({phone}) — {street_address}, {town} {postal_code}"
    if landmark:
        return f"{base} (Landmark: {landmark})"
    return base


@router.get("", response_model=list[OrderOut])
def list_my_orders(
    scope: Literal["all", "active", "delivered"] = Query(default="all"),
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    """Retrieve authenticated customer's active orders or full order history."""
    stmt = (
        select(Order)
        .where(Order.customer_id == customer.id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
        .order_by(Order.created_at.desc())
    )

    if scope == "active":
        stmt = stmt.where(Order.status != "Delivered")
    elif scope == "delivered":
        stmt = stmt.where(Order.status == "Delivered")

    orders = db.execute(stmt).scalars().all()
    return [_to_order_out(order) for order in orders]


@router.get("/{order_id}", response_model=OrderOut)
def get_order_detail(
    order_id: int,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Fetch detailed items and 6-step tracking history for a single customer order."""
    order = db.execute(
        select(Order)
        .where(Order.id == order_id, Order.customer_id == customer.id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
    ).scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")
    return _to_order_out(order)


@router.post("", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
def place_order(
    payload: OrderCreateRequest,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> OrderOut:
    """Place a new Home Delivery or Self Pickup order linked to one selected pharmacy."""
    pharmacy = db.execute(
        select(Pharmacy).where(Pharmacy.id == payload.pharmacy_id, Pharmacy.is_active.is_(True))
    ).scalar_one_or_none()
    if not pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected pharmacy not found.")

    if payload.fulfillment_type == "home_delivery" and not pharmacy.supports_delivery:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This pharmacy does not support Home Delivery.",
        )
    if payload.fulfillment_type == "self_pickup" and not pharmacy.supports_pickup:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This pharmacy does not support Self Pickup.",
        )

    # Resolve Delivery Address for Home Delivery
    address_id: int | None = None
    address_snapshot: str | None = None

    if payload.fulfillment_type == "home_delivery":
        if payload.delivery_address_id is not None:
            saved_addr = db.execute(
                select(DeliveryAddress).where(
                    DeliveryAddress.id == payload.delivery_address_id,
                    DeliveryAddress.customer_id == customer.id,
                )
            ).scalar_one_or_none()
            if not saved_addr:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Selected saved delivery address was not found.",
                )
            address_id = saved_addr.id
            address_snapshot = _format_address_snapshot(
                saved_addr.recipient_name,
                saved_addr.phone,
                saved_addr.street_address,
                saved_addr.town,
                saved_addr.postal_code,
                saved_addr.landmark,
            )
        elif payload.new_delivery_address is not None:
            new_addr_data = payload.new_delivery_address
            address_snapshot = _format_address_snapshot(
                new_addr_data.recipient_name,
                new_addr_data.phone,
                new_addr_data.street_address,
                new_addr_data.town,
                new_addr_data.postal_code,
                new_addr_data.landmark,
            )
            if new_addr_data.save_address:
                if new_addr_data.is_default:
                    db.execute(
                        update(DeliveryAddress)
                        .where(DeliveryAddress.customer_id == customer.id)
                        .values(is_default=False)
                    )
                saved = DeliveryAddress(
                    customer_id=customer.id,
                    label=new_addr_data.label,
                    recipient_name=new_addr_data.recipient_name,
                    phone=new_addr_data.phone,
                    street_address=new_addr_data.street_address,
                    town=new_addr_data.town,
                    landmark=new_addr_data.landmark.strip() if new_addr_data.landmark else None,
                    postal_code=new_addr_data.postal_code,
                    is_default=new_addr_data.is_default,
                )
                db.add(saved)
                db.flush()
                address_id = saved.id

    # Aggregate requested quantities per medicine_id
    aggregated_quantities: dict[int, int] = {}
    for item in payload.items:
        aggregated_quantities[item.medicine_id] = (
            aggregated_quantities.get(item.medicine_id, 0) + item.quantity
        )

    inventory_rows = (
        db.execute(
            select(PharmacyInventory)
            .where(
                PharmacyInventory.pharmacy_id == pharmacy.id,
                PharmacyInventory.medicine_id.in_(list(aggregated_quantities.keys())),
            )
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )
    inv_by_med_id = {row.medicine_id: row for row in inventory_rows}

    subtotal = Decimal("0.00")
    requires_rx = False
    order_items_to_create: list[OrderItem] = []

    for med_id, requested_qty in aggregated_quantities.items():
        inv = inv_by_med_id.get(med_id)
        if not inv or not inv.medicine:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Medicine ID {med_id} is not carried in {pharmacy.name}'s inventory.",
            )
        if inv.availability_status == "Unavailable" or inv.approximate_quantity <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{inv.medicine.name} is currently unavailable at {pharmacy.name}.",
            )
        if requested_qty > inv.approximate_quantity:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Only ~{inv.approximate_quantity} units of {inv.medicine.name} are available "
                    f"at {pharmacy.name} in sample stock."
                ),
            )

        med = inv.medicine
        if med.requires_prescription:
            requires_rx = True

        line_total = (inv.unit_price * requested_qty).quantize(Decimal("0.01"))
        subtotal += line_total

        # Decrement sample pharmacy inventory separately for this pharmacy
        inv.approximate_quantity -= requested_qty
        inv.availability_status = compute_availability_status(inv.approximate_quantity)
        inv.last_updated_at = datetime.now(timezone.utc)

        order_items_to_create.append(
            OrderItem(
                medicine_id=med.id,
                inventory_id=inv.id,
                medicine_name_snapshot=med.name,
                brand_snapshot=med.brand,
                strength_snapshot=med.strength,
                form_snapshot=med.form,
                requires_prescription=med.requires_prescription,
                quantity=requested_qty,
                unit_price=inv.unit_price,
                line_total=line_total,
            )
        )

    if requires_rx and not payload.prescription_acknowledged:
        raise HTTPException(
            status_code=422,
            detail=(
                "Your order contains prescription-required medicine(s). Please acknowledge "
                "that dispensing is subject to pharmacist verification and applicable regulations."
            ),
        )

    delivery_fee = (
        pharmacy.delivery_fee if payload.fulfillment_type == "home_delivery" else Decimal("0.00")
    )
    total_amount = (subtotal + delivery_fee).quantize(Decimal("0.01"))

    year = datetime.now(timezone.utc).year
    order_number = f"ORD-{year}-{secrets.token_hex(3).upper()}"

    is_prepaid = payload.payment_method in ("upi", "card")
    payment_status = "paid" if is_prepaid else "pending"
    payment_ref = (
        payload.payment_reference.strip()
        if payload.payment_reference and payload.payment_reference.strip()
        else (f"PAY-{secrets.token_hex(4).upper()}" if is_prepaid else None)
    )

    order = Order(
        order_number=order_number,
        customer_id=customer.id,
        pharmacy_id=pharmacy.id,
        delivery_address_id=address_id,
        fulfillment_type=payload.fulfillment_type,
        delivery_address_snapshot=address_snapshot,
        status="Order Placed",
        requires_pharmacist_verification=requires_rx,
        prescription_acknowledged=payload.prescription_acknowledged if requires_rx else False,
        prescription_reference=(
            payload.prescription_reference.strip() if payload.prescription_reference else None
        ),
        prescription_file_name=(
            payload.prescription_file_name.strip() if payload.prescription_file_name else None
        ),
        prescription_document_data=payload.prescription_document_data,
        payment_method=payload.payment_method,
        payment_status=payment_status,
        payment_reference=payment_ref,
        customer_notes=payload.customer_notes.strip() if payload.customer_notes else None,
        subtotal_amount=subtotal,
        delivery_fee=delivery_fee,
        total_amount=total_amount,
        is_demo_data=False,
    )
    db.add(order)
    db.flush()

    for oi in order_items_to_create:
        oi.order_id = order.id
        db.add(oi)

    initial_note = (
        f"Order submitted to {pharmacy.name}. Pending pharmacist prescription verification."
        if requires_rx
        else f"Order submitted to {pharmacy.name} for verification."
    )
    db.add(
        OrderStatusHistory(
            order_id=order.id,
            status="Order Placed",
            note=initial_note,
            actor_role="customer",
        )
    )

    create_notification(
        db=db,
        user_id=customer.user_id,
        title=f"Order {order_number} Placed",
        message=f"Sent to {pharmacy.name} ({'Prepaid' if is_prepaid else 'Cash on Delivery'}).",
        category="order",
        link_path=f"/orders/{order.id}",
    )
    if pharmacy.owner_user_id:
        create_notification(
            db=db,
            user_id=pharmacy.owner_user_id,
            title=f"New Order {order_number}",
            message=f"{len(order_items_to_create)} item(s) · {'Rx Verification Required' if requires_rx else 'OTC Order'}",
            category="order",
            link_path="/owner?tab=orders",
        )

    db.commit()

    created = db.execute(
        select(Order)
        .where(Order.id == order.id)
        .options(
            selectinload(Order.pharmacy),
            selectinload(Order.items),
            selectinload(Order.status_history),
        )
    ).scalar_one()
    return _to_order_out(created)


@router.get("/{order_id}/reorder-draft")
def get_reorder_draft(
    order_id: int,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> dict:
    """Return current pharmacy and available line items to hydrate a 1-click reorder draft."""
    order = db.execute(
        select(Order)
        .where(Order.id == order_id, Order.customer_id == customer.id)
        .options(selectinload(Order.pharmacy), selectinload(Order.items))
    ).scalar_one_or_none()
    if not order or not order.pharmacy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found.")

    pharmacy = order.pharmacy
    med_ids = [item.medicine_id for item in order.items]
    inv_rows = (
        db.execute(
            select(PharmacyInventory)
            .where(
                PharmacyInventory.pharmacy_id == pharmacy.id,
                PharmacyInventory.medicine_id.in_(med_ids),
            )
            .options(selectinload(PharmacyInventory.medicine))
        )
        .scalars()
        .all()
    )
    inv_map = {row.medicine_id: row for row in inv_rows}

    available_items = []
    skipped_items = []
    for item in order.items:
        inv = inv_map.get(item.medicine_id)
        if not inv or not inv.medicine or inv.approximate_quantity <= 0 or inv.availability_status == "Unavailable":
            skipped_items.append(item.medicine_name_snapshot)
            continue
        med = inv.medicine
        available_items.append(
            {
                "medicine_id": med.id,
                "name": med.name,
                "brand": med.brand,
                "strength": med.strength,
                "form": med.form,
                "requires_prescription": med.requires_prescription,
                "unit_price": float(inv.unit_price),
                "approximate_quantity": inv.approximate_quantity,
                "quantity": min(item.quantity, inv.approximate_quantity),
            }
        )

    return {
        "pharmacy": {
            "pharmacy_id": pharmacy.id,
            "pharmacy_name": pharmacy.name,
            "town": pharmacy.town,
            "address_line": pharmacy.address_line,
            "phone": pharmacy.phone,
            "delivery_fee": float(pharmacy.delivery_fee),
            "supports_delivery": pharmacy.supports_delivery,
            "supports_pickup": pharmacy.supports_pickup,
        },
        "items": available_items,
        "skipped_items": skipped_items,
    }
