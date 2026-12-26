"""When a lead was won and who won it. Kept on the lead so a later handover does not move the revenue."""

import uuid
from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.leads.models import Lead
from app.pipeline.models import PipelineStage

IST = ZoneInfo("Asia/Kolkata")


def lead_day_moment(day: date) -> datetime:
    """Noon in India on that day: a date without a time that stays on the same day everywhere."""
    return datetime.combine(day, time(12, 0), tzinfo=IST)


def mark_lead_outcome(lead: Lead, *, won: bool, now: datetime) -> None:
    """Call after every stage change. The person who owns the lead at that moment gets the credit."""
    if not won:
        lead.won_at = None
        lead.won_by_id = None
    elif lead.won_at is None:
        lead.won_at = now
        lead.won_by_id = lead.owner_id


def mark_stage_leads(db: Session, *, project_id: uuid.UUID, key: str, won: bool) -> None:
    """A stage started or stopped counting as won. Use the day each lead really got there."""
    leads = list(db.scalars(select(Lead).where(Lead.project_id == project_id, Lead.status == key)).all())
    moved: dict[uuid.UUID, datetime] = {}
    if won and leads:
        rows = db.scalars(
            select(AuditLog)
            .where(
                AuditLog.action == "lead_updated",
                AuditLog.target_type == "lead",
                AuditLog.target_id.in_([lead.id for lead in leads]),
            )
            .order_by(AuditLog.created_at)
        ).all()
        for row in rows:
            status = ((row.context or {}).get("changes") or {}).get("status") or {}
            if status.get("to") == key and row.target_id is not None:
                moved[row.target_id] = row.created_at
    for lead in leads:
        since = moved.get(lead.id)
        if since is None:
            since = lead.created_at if lead.enquiry_date is None else lead_day_moment(lead.enquiry_date)
        mark_lead_outcome(lead, won=won, now=min(since, datetime.now(UTC)))


def closed_lead_condition() -> ColumnElement[bool]:
    """SQL: the lead is won or lost. Same rule as is_closed_stage, for lists and counts."""
    own_stage = select(PipelineStage.id).where(
        PipelineStage.project_id == Lead.project_id,
        PipelineStage.key == Lead.status,
    )
    closed_stage = own_stage.where(or_(PipelineStage.is_won.is_(True), PipelineStage.is_lost.is_(True)))
    return or_(
        closed_stage.exists(),
        and_(~own_stage.exists(), func.lower(Lead.status).in_(("won", "lost", "unqualified"))),
    )
