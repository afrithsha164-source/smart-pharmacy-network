"""In-app notifications and customer medicine refill reminder endpoints."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.ws import ws_manager
from app.database import get_db
from app.models import Customer, Notification, RefillReminder, User
from app.schemas import (
    NotificationOut,
    RefillReminderCreateRequest,
    RefillReminderOut,
)
from app.security import get_current_customer, get_current_user

router = APIRouter(tags=["Notifications & Reminders"])


# ---------------------------------------------------------------------------
# Notifications (All authenticated roles)
# ---------------------------------------------------------------------------


@router.get("/api/notifications", response_model=dict)
def list_my_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Return notifications and unread count for the authenticated user."""
    stmt = (
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(limit)
    )
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))

    items = db.execute(stmt).scalars().all()
    unread_count = (
        db.execute(
            select(func.count(Notification.id)).where(
                Notification.user_id == current_user.id,
                Notification.is_read.is_(False),
            )
        ).scalar()
        or 0
    )

    return {
        "unread_count": int(unread_count),
        "items": [NotificationOut.model_validate(n).model_dump() for n in items],
    }


@router.post("/api/notifications/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationOut:
    """Mark a single notification as read."""
    notif = db.execute(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == current_user.id,
        )
    ).scalar_one_or_none()
    if not notif:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )
    notif.is_read = True
    db.commit()
    db.refresh(notif)
    return NotificationOut.model_validate(notif)


@router.post("/api/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Mark all notifications for the current user as read."""
    db.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.commit()
    return {"message": "All notifications marked as read."}


# ---------------------------------------------------------------------------
# Medicine Refill Reminders (Customer role)
# ---------------------------------------------------------------------------


@router.get("/api/reminders", response_model=list[RefillReminderOut])
def list_refill_reminders(
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> list[RefillReminderOut]:
    """List the customer's recurring medicine refill reminders."""
    rows = (
        db.execute(
            select(RefillReminder)
            .where(RefillReminder.customer_id == customer.id)
            .order_by(RefillReminder.next_refill_at.asc())
        )
        .scalars()
        .all()
    )
    return [RefillReminderOut.model_validate(r) for r in rows]


@router.post("/api/reminders", response_model=RefillReminderOut, status_code=status.HTTP_201_CREATED)
def create_refill_reminder(
    payload: RefillReminderCreateRequest,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> RefillReminderOut:
    """Create a recurring refill reminder for a medicine."""
    now = datetime.now(timezone.utc)
    reminder = RefillReminder(
        customer_id=customer.id,
        medicine_id=payload.medicine_id,
        pharmacy_id=payload.pharmacy_id,
        medicine_name=payload.medicine_name.strip(),
        dosage_schedule=payload.dosage_schedule.strip() if payload.dosage_schedule else None,
        interval_days=payload.interval_days,
        next_refill_at=now + timedelta(days=payload.interval_days),
        is_active=True,
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)
    return RefillReminderOut.model_validate(reminder)


@router.delete("/api/reminders/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_refill_reminder(
    reminder_id: int,
    customer: Customer = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> None:
    """Delete a customer's refill reminder."""
    reminder = db.execute(
        select(RefillReminder).where(
            RefillReminder.id == reminder_id,
            RefillReminder.customer_id == customer.id,
        )
    ).scalar_one_or_none()
    if not reminder:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Refill reminder not found.",
        )
    db.delete(reminder)
    db.commit()


@router.websocket("/ws/live")
async def websocket_live_feed(websocket: WebSocket) -> None:
    """Real-time WebSocket stream for order status, IoT excursions, and verification updates."""
    await ws_manager.connect(websocket)
    try:
        while True:
            # Keep connection alive; ignore client ping frames
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:  # noqa: BLE001
        ws_manager.disconnect(websocket)
