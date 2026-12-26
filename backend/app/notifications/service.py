"""Write and read messages inside the app. No emails are sent."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.leads.models import Lead
from app.notifications.models import Notification
from app.notifications.schemas import NotificationItem, NotificationList
from app.users.models import User

NEW_LEAD = "new_lead"
MOVED = "moved"
ASKED_AGAIN = "asked_again"
WAITING = "waiting"
LATE_CALL = "late_call"


def notify(db: Session, *, user_id: uuid.UUID, kind: str, text: str, lead: Lead | None = None) -> None:
    """The caller commits, so the message and the change it is about are saved together."""
    db.add(
        Notification(
            user_id=user_id,
            kind=kind,
            text=text if len(text) <= 300 else f"{text[:297]}...",
            lead_id=None if lead is None else lead.id,
            created_at=datetime.now(UTC),
        )
    )


def lead_name(lead: Lead) -> str:
    return f"{lead.full_name} ({lead.lead_number})"


def list_notifications(db: Session, user: User, *, limit: int = 30) -> NotificationList:
    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc(), Notification.id)
        .limit(limit)
    ).all()
    unread = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
    )
    return NotificationList(
        unread=int(unread or 0),
        items=[
            NotificationItem(
                id=str(row.id),
                kind=row.kind,
                text=row.text,
                lead_id=None if row.lead_id is None else str(row.lead_id),
                created_at=row.created_at,
                is_read=row.read_at is not None,
            )
            for row in rows
        ],
    )


def mark_all_read(db: Session, user: User) -> None:
    db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    db.commit()
