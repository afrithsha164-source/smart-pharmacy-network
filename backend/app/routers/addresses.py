"""Customer saved delivery address CRUD routes."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Customer, DeliveryAddress
from app.schemas import DeliveryAddressCreate, DeliveryAddressOut, DeliveryAddressUpdate
from app.security import get_current_customer

router = APIRouter(prefix="/api/addresses", tags=["Delivery Addresses"])


def _clear_default_addresses(db: Session, customer_id: int) -> None:
    db.execute(
        update(DeliveryAddress)
        .where(DeliveryAddress.customer_id == customer_id)
        .values(is_default=False)
    )


@router.get("", response_model=list[DeliveryAddressOut])
def list_addresses(
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[DeliveryAddress]:
    """List saved delivery addresses for the signed-in customer."""
    return list(
        db.execute(
            select(DeliveryAddress)
            .where(DeliveryAddress.customer_id == customer.id)
            .order_by(DeliveryAddress.is_default.desc(), DeliveryAddress.created_at.desc())
        )
        .scalars()
        .all()
    )


@router.post("", response_model=DeliveryAddressOut, status_code=status.HTTP_201_CREATED)
def create_address(
    payload: DeliveryAddressCreate,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> DeliveryAddress:
    """Create and save a new customer delivery address."""
    existing_count = len(
        db.execute(
            select(DeliveryAddress.id).where(DeliveryAddress.customer_id == customer.id)
        ).all()
    )
    should_be_default = payload.is_default or existing_count == 0
    if should_be_default:
        _clear_default_addresses(db, customer.id)

    address = DeliveryAddress(
        customer_id=customer.id,
        label=payload.label,
        recipient_name=payload.recipient_name,
        phone=payload.phone,
        street_address=payload.street_address,
        town=payload.town,
        landmark=payload.landmark.strip() if payload.landmark else None,
        postal_code=payload.postal_code,
        is_default=should_be_default,
    )
    db.add(address)
    db.commit()
    db.refresh(address)
    return address


@router.put("/{address_id}", response_model=DeliveryAddressOut)
def update_address(
    address_id: int,
    payload: DeliveryAddressUpdate,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> DeliveryAddress:
    """Update an existing delivery address owned by the signed-in customer."""
    address = db.execute(
        select(DeliveryAddress).where(
            DeliveryAddress.id == address_id,
            DeliveryAddress.customer_id == customer.id,
        )
    ).scalar_one_or_none()
    if not address:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Delivery address not found."
        )

    if payload.is_default:
        _clear_default_addresses(db, customer.id)

    address.label = payload.label
    address.recipient_name = payload.recipient_name
    address.phone = payload.phone
    address.street_address = payload.street_address
    address.town = payload.town
    address.landmark = payload.landmark.strip() if payload.landmark else None
    address.postal_code = payload.postal_code
    address.is_default = payload.is_default
    db.commit()
    db.refresh(address)
    return address


@router.delete("/{address_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_address(
    address_id: int,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a saved delivery address owned by the signed-in customer."""
    address = db.execute(
        select(DeliveryAddress).where(
            DeliveryAddress.id == address_id,
            DeliveryAddress.customer_id == customer.id,
        )
    ).scalar_one_or_none()
    if not address:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Delivery address not found."
        )

    was_default = address.is_default
    db.delete(address)
    db.flush()

    if was_default:
        replacement = db.execute(
            select(DeliveryAddress)
            .where(DeliveryAddress.customer_id == customer.id)
            .order_by(DeliveryAddress.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if replacement:
            replacement.is_default = True

    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
