"""Notification responses."""

from datetime import datetime

from pydantic import BaseModel


class NotificationItem(BaseModel):
    id: str
    kind: str
    text: str
    lead_id: str | None
    created_at: datetime
    is_read: bool


class NotificationList(BaseModel):
    unread: int
    items: list[NotificationItem]
