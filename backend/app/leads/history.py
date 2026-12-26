"""Audit rows for handovers, and the plain sentences shown in a lead's history."""

import uuid
from collections.abc import Iterable
from datetime import date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.audit.service import record_audit
from app.leads.models import Lead
from app.leads.outcome import IST
from app.notifications.service import MOVED, lead_name, notify
from app.users.models import User

_STATUS_LABELS = {"in_progress": "In Progress"}
_PRIORITY_LABELS = {"high": "Hot", "medium": "Warm", "low": "Cold"}
_FIELD_LABELS = {
    "full_name": "name",
    "mobile": "mobile number",
    "alternate_mobile": "alternate mobile",
    "company_name": "company",
    "expected_value": "expected value",
    "order_amount": "order amount",
    "enquiry_date": "enquiry date",
    "reference_name": "reference",
    "call_summary": "call note",
    "lead_source": "source",
    "extra_values": "project fields",
}
# These have their own sentence, so they are not listed again under "Updated".
_OWN_SENTENCE = {"status", "priority", "plan_step", "next_followup_at", "owner_id", "project_id"}


def user_names(db: Session, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, str]:
    wanted = set(ids)
    if not wanted:
        return {}
    return {row.id: row.full_name for row in db.execute(select(User.id, User.full_name).where(User.id.in_(wanted)))}


def owner_change(names: dict[uuid.UUID, str], from_id: uuid.UUID, to_id: uuid.UUID) -> dict[str, str]:
    """Names are stored too: the history must still read well after an account is deleted."""
    return {
        "from": str(from_id),
        "to": str(to_id),
        "from_name": names.get(from_id, "a former member"),
        "to_name": names.get(to_id, "a former member"),
    }


def hand_over_leads(
    db: Session,
    leads: list[Lead],
    *,
    to_owner_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    now: datetime,
    ip_address: str | None,
) -> None:
    """Give leads to another person and write it in every lead's own history."""
    names = user_names(db, {lead.owner_id for lead in leads} | {to_owner_id})
    if leads and to_owner_id != actor_id:
        text = f"{lead_name(leads[0])} is yours now." if len(leads) == 1 else f"{len(leads)} leads are yours now."
        notify(db, user_id=to_owner_id, kind=MOVED, text=text, lead=leads[0] if len(leads) == 1 else None)
    for lead in leads:
        change = owner_change(names, lead.owner_id, to_owner_id)
        set_owner(lead, to_owner_id, now)
        lead.updated_at = now
        record_audit(
            db,
            action="lead_updated",
            actor_id=actor_id,
            target_type="lead",
            target_id=lead.id,
            context={"fields": ["owner_id"], "changes": {"owner_id": change}, "owner_id": str(to_owner_id)},
            ip_address=ip_address,
        )


def set_owner(lead: Lead, owner_id: uuid.UUID, now: datetime) -> None:
    """The new person gets the full time for the first call."""
    lead.owner_id = owner_id
    lead.owner_since = now
    lead.late_told_at = None


def share_leads(
    db: Session,
    leads: list[Lead],
    *,
    to_owner_ids: list[uuid.UUID],
    actor_id: uuid.UUID | None,
    now: datetime,
    ip_address: str | None,
) -> None:
    """Deal leads out one by one, like cards, so nobody gets more than one extra."""
    for turn, person in enumerate(to_owner_ids):
        hand_over_leads(
            db, leads[turn :: len(to_owner_ids)], to_owner_id=person, actor_id=actor_id, now=now, ip_address=ip_address
        )


def owner_ids_in(rows: Iterable[AuditLog]) -> set[uuid.UUID]:
    """Owners named only by id (rows written before names were stored)."""
    found: set[uuid.UUID] = set()
    for row in rows:
        change = ((row.context or {}).get("changes") or {}).get("owner_id")
        if isinstance(change, dict) and "to_name" not in change:
            for side in ("from", "to"):
                try:
                    found.add(uuid.UUID(str(change.get(side))))
                except ValueError:
                    continue
    return found


def _label_status(value: Any) -> str:
    return _STATUS_LABELS.get(str(value), str(value).replace("_", " ").title()) if value else "—"


def _label_priority(value: Any) -> str:
    return _PRIORITY_LABELS.get(str(value), str(value)) if value else "—"


def _when(value: Any) -> str:
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return str(value)[:10]
    local = moment.astimezone(IST)
    return f"{local.day} {local.strftime('%b %Y, %I:%M %p')}"


def _day(value: Any) -> str:
    try:
        day = date.fromisoformat(str(value))
    except ValueError:
        return str(value)
    return f"{day.day} {day.strftime('%b %Y')}"


def _changed(value: Any) -> bool:
    return isinstance(value, dict) and value.get("from") != value.get("to")


def _side(change: dict[str, Any], side: str, names: dict[uuid.UUID, str]) -> str:
    stored = change.get(f"{side}_name")
    if stored:
        return str(stored)
    try:
        return names.get(uuid.UUID(str(change.get(side))), "a former member")
    except ValueError:
        return "a former member"


def activity_message(action: str, context: dict[str, Any] | None, names: dict[uuid.UUID, str]) -> str:
    """Every change of one save, as short sentences joined by a dot."""
    ctx = context or {}
    raw_changes = ctx.get("changes")
    changes: dict[str, Any] = raw_changes if isinstance(raw_changes, dict) else {}

    if action == "lead_call_logged":
        outcome = "Connected" if ctx.get("outcome") == "connected" else "No answer"
        summary = str(ctx.get("summary") or "").strip()
        return f"{outcome}: {summary}" if summary and summary.lower() != outcome.lower() else outcome
    if action == "lead_created":
        if ctx.get("from_website"):
            return "Lead came in through the website form"
        return "Lead imported from a file" if ctx.get("imported") else "Lead created and assigned"
    if action == "lead_deleted":
        return "Lead deleted"
    if action == "lead_restored":
        return "Lead restored"
    if action == "lead_enquired_again":
        when = _day(ctx.get("date"))
        source = f" from {ctx['source']}" if ctx.get("source") else ""
        wants = f": {ctx['requirement']}" if ctx.get("requirement") else ""
        return f"Enquired again on {when}{source}{wants}"
    if action != "lead_updated":
        return action.replace("_", " ").capitalize()

    parts: list[str] = []
    note = changes.get("note")
    has_note = isinstance(note, str) and bool(note.strip())
    if has_note:
        parts.append(str(note).strip())
    if _changed(changes.get("project_id")):
        parts.append(f"Moved to project {changes['project_id'].get('to_name') or 'none'}")
    if _changed(changes.get("status")):
        change = changes["status"]
        parts.append(f"Status changed {_label_status(change.get('from'))} → {_label_status(change.get('to'))}")
    if _changed(changes.get("owner_id")):
        change = changes["owner_id"]
        parts.append(f"Handed over from {_side(change, 'from', names)} to {_side(change, 'to', names)}")
    if _changed(changes.get("priority")):
        change = changes["priority"]
        parts.append(f"Priority changed {_label_priority(change.get('from'))} → {_label_priority(change.get('to'))}")
    if _changed(changes.get("plan_step")):
        change = changes["plan_step"]
        parts.append(f"Plan step {change.get('from')} → {change.get('to')}")
    if _changed(changes.get("next_followup_at")):
        due = changes["next_followup_at"].get("to")
        parts.append("Follow-up cleared" if due is None else f"Follow-up set for {_when(due)}")
    if _changed(changes.get("order_amount")):
        amount = changes["order_amount"].get("to")
        parts.append("Order amount cleared" if amount is None else f"Order amount ₹{float(amount):,.0f}")

    raw_fields = ctx.get("fields")
    fields = [str(name) for name in raw_fields] if isinstance(raw_fields, list) else []
    rest = [
        name
        for name in fields
        if name not in _OWN_SENTENCE
        and not (name == "requirement" and has_note)
        and not (name == "order_amount" and "order_amount" in changes)
    ]
    if rest:
        parts.append(f"Updated {', '.join(_FIELD_LABELS.get(name, name.replace('_', ' ')) for name in rest)}")
    return " · ".join(parts) or "Lead updated"
