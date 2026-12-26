"""Lead use cases. Visibility follows the caller's company and ownership scope."""

import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import BigInteger, and_, case, cast, false, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app.access.rbac import is_platform_admin, sees_whole_business, users_with_permission
from app.access.scope import record_is_in_scope, resolve_record_scope
from app.audit.models import AuditLog
from app.audit.service import record_audit
from app.common.exceptions import AppError, ErrorCode
from app.common.mobile import normalize_lead_mobile
from app.core.logging import log_event
from app.lead_fields.service import active_fields_for_project, normalize_extra_values
from app.leads.history import activity_message, owner_change, owner_ids_in, set_owner, user_names
from app.leads.models import Lead, LeadCall
from app.leads.outcome import IST, closed_lead_condition, lead_day_moment, mark_lead_outcome
from app.leads.schemas import (
    CreateLeadCallRequest,
    CreateLeadRequest,
    LeadActivityItem,
    LeadActivityList,
    LeadAssignee,
    LeadAssigneeList,
    LeadCallList,
    LeadCallPublic,
    LeadDueCounts,
    LeadStatusCounts,
    UpdateLeadRequest,
    normalize_priority,
    normalize_status,
)
from app.notifications.service import ASKED_AGAIN, MOVED, NEW_LEAD, lead_name, notify
from app.organization.models import ACTIVE, Company, Project
from app.permissions.service import get_permission_keys
from app.pipeline.service import (
    assert_stage_key,
    entry_stage_key,
    equivalent_stage_key,
    is_closed_stage,
    is_lost_stage,
    is_won_stage,
)
from app.team.service import (
    ensure_project_member,
    mark_lead_turn,
    next_salesperson,
    project_ids_for_member,
    waiting_lead_condition,
)
from app.users.models import User

_PRIORITY_FILTER_VALUES: dict[str, tuple[str, ...]] = {
    "high": ("high", "Hot"),
    "medium": ("medium", "Warm"),
    "low": ("low", "Cold"),
}
_STATUS_FILTER_VALUES: dict[str, tuple[str, ...]] = {
    "new": ("new", "New"),
    "contacted": ("contacted", "Contacted"),
    "in_progress": ("in_progress", "In Progress"),
    "qualified": ("qualified", "Qualified"),
    "won": ("won", "Won"),
    "lost": ("lost", "Lost", "unqualified"),
    "nurture": ("nurture", "Nurture"),
}

logger = logging.getLogger("app.leads")
_MOBILE = re.compile(r"^\+?[0-9][0-9\s\-()]{7,18}$")
_NOTE_LABELS = frozenset(
    {
        "call summary",
        "follow-up notes",
        "follow up notes",
        "remarks",
        "discussion summary",
    }
)
_NOTE_KEYS = frozenset({"call_summary", "follow_up_notes", "followup_notes", "remarks"})
ASSIGN_PERMISSION = "leads.assign"
DELETE_PERMISSION = "leads.delete"


@dataclass(frozen=True)
class LeadFilters:
    search: str | None = None
    status: str | None = None
    owner_id: uuid.UUID | None = None
    source: str | None = None
    priority: str | None = None
    next_followup_on: date | None = None
    project_id: uuid.UUID | None = None
    plan_step: str | None = None
    exclude_lost: bool = False
    has_followup: bool = False
    due: str | None = None
    followup_from: date | None = None
    followup_to: date | None = None
    sort: str = "newest"
    deleted: bool = False
    waiting: bool = False


def _validation(field: str, code: str, message: str) -> AppError:
    return AppError(
        ErrorCode.VALIDATION_ERROR,
        message,
        422,
        details=[{"field": field, "code": code, "message": message}],
    )


def _not_found() -> AppError:
    return AppError(ErrorCode.NOT_FOUND, "Lead not found.", 404)


def _clean_mobile(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    digits = "".join(character for character in value if character.isdigit())
    if _MOBILE.fullmatch(value) is None or not 8 <= len(digits) <= 15:
        raise _validation(field, "INVALID_MOBILE", "Enter a valid mobile number.")
    return value


def _active_company(db: Session, company_id: uuid.UUID) -> Company:
    company = db.get(Company, company_id)
    if company is None:
        raise _validation("company_id", "UNKNOWN_COMPANY", "Company not found.")
    if company.status != "active":
        raise _validation("company_id", "INACTIVE_COMPANY", "Company is not active.")
    return company


def _company_id_for_create(db: Session, actor: User, requested: uuid.UUID | None) -> uuid.UUID:
    if is_platform_admin(actor):
        company_id = actor.company_id if requested is None else requested
        if company_id is None:
            raise _validation("company_id", "REQUIRED", "Company is required.")
        _active_company(db, company_id)
        return company_id
    if actor.company_id is None:
        raise AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)
    if requested is not None and requested != actor.company_id:
        raise AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)
    _active_company(db, actor.company_id)
    return actor.company_id


def _owner_for_company(
    db: Session,
    actor: User,
    owner_id: uuid.UUID,
    company_id: uuid.UUID,
    *,
    reassigning: bool,
) -> User:
    if reassigning and ASSIGN_PERMISSION not in get_permission_keys(db, actor.id):
        raise AppError(ErrorCode.FORBIDDEN, "You cannot assign leads to other users.", 403)
    owner = db.get(User, owner_id)
    if owner is None or not owner.is_active or owner.company_id != company_id:
        raise _validation("owner_id", "UNKNOWN_OWNER", "Owner not found.")
    if reassigning:
        scope = resolve_record_scope(db, actor)
        if not record_is_in_scope(scope, owner_id=owner.id, company_id=company_id):
            raise _validation("owner_id", "UNKNOWN_OWNER", "Owner not found.")
    return owner


def _visible(db: Session, actor: User, lead_id: uuid.UUID) -> Lead:
    lead = db.get(Lead, lead_id)
    if lead is None or lead.is_deleted:
        raise _not_found()
    scope = resolve_record_scope(db, actor)
    if not record_is_in_scope(scope, owner_id=lead.owner_id, company_id=lead.company_id):
        raise _not_found()
    return lead


def lock_company(db: Session, company_id: uuid.UUID) -> None:
    """Two people saving at the same moment must not get the same lead number or slip past the duplicate check."""
    db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(str(company_id), 0))))


def check_duplicate_mobile(
    db: Session,
    actor: User,
    *,
    company_id: uuid.UUID,
    mobile: str,
    lead_id: uuid.UUID | None = None,
) -> None:
    """Stop when another live lead of the business has this number. Says who has it, nothing else about the lead."""
    conditions = [Lead.company_id == company_id, Lead.is_deleted.is_(False), Lead.mobile == mobile]
    if lead_id is not None:
        conditions.append(Lead.id != lead_id)
    row = db.execute(
        select(Lead.id, Lead.lead_number, Lead.owner_id, User.full_name)
        .join(User, User.id == Lead.owner_id)
        .where(*conditions)
        .order_by(Lead.created_at)
        .limit(1)
    ).first()
    if row is None:
        return
    mine = row.owner_id == actor.id
    message = f"This mobile number is already on lead {row.lead_number}, with {'you' if mine else row.full_name}."
    details = [{"field": "mobile", "code": "DUPLICATE", "message": message}]
    if record_is_in_scope(resolve_record_scope(db, actor), owner_id=row.owner_id, company_id=company_id):
        details.append({"field": "lead_id", "code": "EXISTING_LEAD", "message": str(row.id)})
    raise AppError(ErrorCode.DUPLICATE_LEAD, message, 409, details=details)


def _next_lead_number(db: Session, company_id: uuid.UUID, project: Project | None = None) -> str:
    if project is None:
        number = db.execute(text("SELECT nextval('lead_number_seq')")).scalar_one()
        return f"LEAD-{int(number):06d}"
    # Look at the whole company: numbers are unique there, and a lead keeps its number when it moves
    # to another project. Deleted leads count too, so a number is never used twice.
    prefix = f"{project.code}-"
    suffix = func.substr(Lead.lead_number, len(prefix) + 1)
    highest = db.scalar(
        select(func.max(cast(suffix, BigInteger))).where(
            Lead.company_id == company_id,
            func.left(Lead.lead_number, len(prefix)) == prefix,
            suffix.regexp_match("^[0-9]{1,9}$"),
        )
    )
    return f"{project.code}-{int(highest or 0) + 1:04d}"


def _project_for_lead(
    db: Session,
    actor: User,
    company_id: uuid.UUID,
    project_id: uuid.UUID | None,
    *,
    required: bool,
) -> Project | None:
    if project_id is None:
        if required:
            raise _validation("project_id", "REQUIRED", "Choose a project.")
        return None
    project = db.get(Project, project_id)
    if project is None or project.status != ACTIVE or project.company_id != company_id:
        raise _validation("project_id", "UNKNOWN_PROJECT", "Choose a project.")
    if is_platform_admin(actor):
        return project
    if actor.company_id != company_id:
        raise _validation("project_id", "UNKNOWN_PROJECT", "Choose a project.")
    member_ids = project_ids_for_member(db, actor.id)
    if project.id not in member_ids:
        raise _validation("project_id", "NOT_ASSIGNED", "You are not assigned to this project.")
    return project


def project_names_for_leads(db: Session, leads: list[Lead]) -> dict[uuid.UUID, str]:
    ids = {lead.project_id for lead in leads if lead.project_id is not None}
    if not ids:
        return {}
    rows = db.execute(select(Project.id, Project.name).where(Project.id.in_(ids))).all()
    return {project_id: name for project_id, name in rows}


def _search_clause(term: str) -> Any:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"
    return or_(
        Lead.full_name.ilike(pattern, escape="\\"),
        Lead.mobile.ilike(pattern, escape="\\"),
        Lead.alternate_mobile.ilike(pattern, escape="\\"),
        Lead.email.ilike(pattern, escape="\\"),
        Lead.company_name.ilike(pattern, escape="\\"),
        Lead.lead_number.ilike(pattern, escape="\\"),
        Lead.city.ilike(pattern, escape="\\"),
        Lead.requirement.ilike(pattern, escape="\\"),
        Lead.call_summary.ilike(pattern, escape="\\"),
        *_phone_clause(term),
    )


def _phone_clause(term: str) -> list[ColumnElement[bool]]:
    """+91 98765-43210 finds the lead stored as 9876543210."""
    if re.fullmatch(r"[\d\s()+\-.]{8,}", term) is None:
        return []
    try:
        number = normalize_lead_mobile(term)
    except ValueError:
        return []
    return [] if number is None else [Lead.mobile == number]


_PRIORITY_ORDER = case(
    (Lead.priority.in_(_PRIORITY_FILTER_VALUES["high"]), 0),
    (Lead.priority.in_(_PRIORITY_FILTER_VALUES["low"]), 2),
    else_=1,
)


def _followup_range(first: date | None, last: date | None) -> list[ColumnElement[bool]]:
    """Follow-ups between two Indian calendar days, both included."""
    conditions: list[ColumnElement[bool]] = []
    if first is not None:
        conditions.append(Lead.next_followup_at >= datetime(first.year, first.month, first.day, tzinfo=IST))
    if last is not None:
        end = datetime(last.year, last.month, last.day, tzinfo=IST) + timedelta(days=1)
        conditions.append(Lead.next_followup_at < end)
    return conditions


def _due_conditions(due: str) -> list[ColumnElement[bool]]:
    """Reminder groups by the Indian calendar day. Won and lost leads never have one."""
    now = datetime.now(IST)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow = today + timedelta(days=1)
    window = {
        "late": Lead.next_followup_at < today,
        "today": and_(Lead.next_followup_at >= today, Lead.next_followup_at < tomorrow),
        "upcoming": Lead.next_followup_at >= tomorrow,
        "none": Lead.next_followup_at.is_(None),
    }[due]
    return [window, ~closed_lead_condition()]


def lead_scope_conditions(db: Session, actor: User, *, deleted: bool = False) -> list[ColumnElement[bool]] | None:
    """The leads this user may see, as SQL conditions. None means they see no leads.

    Shared by the Leads list and the AI assistant, so both follow the same rules:
    company and owner scope, and salespeople only on projects they are assigned to
    (plus their own leads that have no project).
    """
    scope = resolve_record_scope(db, actor)
    if scope.owner_ids is not None and not scope.owner_ids:
        return None
    conditions: list[ColumnElement[bool]] = [Lead.is_deleted.is_(deleted)]
    if scope.company_id is not None:
        conditions.append(Lead.company_id == scope.company_id)
    if scope.owner_ids is not None:
        conditions.append(Lead.owner_id.in_(scope.owner_ids))
    # Users who see only their own records also see only the projects they are assigned to.
    if not sees_whole_business(actor):
        member_ids = project_ids_for_member(db, actor.id)
        if not member_ids:
            return None
        conditions.append(or_(Lead.project_id.in_(member_ids), Lead.project_id.is_(None)))
    return conditions


def list_leads(
    db: Session,
    *,
    actor: User,
    filters: LeadFilters,
    limit: int,
    offset: int,
) -> tuple[list[Lead], int]:
    scope = resolve_record_scope(db, actor)
    if scope.owner_ids is not None and filters.owner_id is not None and filters.owner_id not in scope.owner_ids:
        return [], 0
    if filters.deleted and DELETE_PERMISSION not in get_permission_keys(db, actor.id):
        raise AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)
    visible = lead_scope_conditions(db, actor, deleted=filters.deleted)
    if visible is None:
        return [], 0

    conditions: list[ColumnElement[bool]] = list(visible)
    if filters.owner_id is not None:
        conditions.append(Lead.owner_id == filters.owner_id)
    if filters.waiting:
        conditions.append(_waiting(db, actor))
    if filters.status is not None:
        key = normalize_status(filters.status)
        status_values = _STATUS_FILTER_VALUES.get(key, (key, filters.status))
        conditions.append(Lead.status.in_(status_values))
    if filters.priority is not None:
        priority_values = _PRIORITY_FILTER_VALUES.get(normalize_priority(filters.priority), (filters.priority,))
        conditions.append(Lead.priority.in_(priority_values))
    if filters.source is not None and filters.source.strip():
        conditions.append(Lead.lead_source == filters.source.strip())
    if filters.project_id is not None:
        conditions.append(Lead.project_id == filters.project_id)
    if filters.plan_step is not None and filters.plan_step.strip():
        conditions.append(Lead.plan_step == filters.plan_step.strip())
    if filters.exclude_lost:
        # Closed outcomes (lost + won) leave Reminders / Follow-ups until reopened with a due date.
        conditions.append(~closed_lead_condition())
    if filters.due is not None:
        conditions.extend(_due_conditions(filters.due))
    conditions.extend(_followup_range(filters.followup_from, filters.followup_to))
    if filters.has_followup:
        conditions.append(Lead.next_followup_at.is_not(None))
    if filters.next_followup_on is not None:
        start = datetime(
            filters.next_followup_on.year,
            filters.next_followup_on.month,
            filters.next_followup_on.day,
            tzinfo=IST,
        )
        conditions.append(Lead.next_followup_at >= start)
        conditions.append(Lead.next_followup_at < start + timedelta(days=1))
    if filters.search is not None and filters.search.strip():
        conditions.append(_search_clause(filters.search.strip()))

    total = int(db.scalar(select(func.count()).select_from(Lead).where(*conditions)) or 0)
    newest = (Lead.created_at.desc(), Lead.lead_number.desc(), Lead.id)
    order = {
        "newest": newest,
        "followup": (Lead.next_followup_at.asc().nulls_last(), *newest),
        "updated": (Lead.updated_at.desc(), Lead.id),
        "priority": (_PRIORITY_ORDER, Lead.next_followup_at.asc().nulls_last(), *newest),
        "name": (func.lower(Lead.full_name), Lead.id),
    }[filters.sort]
    stmt = select(Lead).where(*conditions).order_by(*order).limit(limit).offset(offset)
    return list(db.scalars(stmt).all()), total


def _waiting(db: Session, actor: User) -> ColumnElement[bool]:
    return false() if actor.company_id is None else waiting_lead_condition(db, actor.company_id)


def lead_due_counts(
    db: Session,
    *,
    actor: User,
    project_id: uuid.UUID | None = None,
    followup_from: date | None = None,
    followup_to: date | None = None,
) -> LeadDueCounts:
    """How many open leads are late, due today and coming up. Used by the bell and the reminder tabs."""
    visible = lead_scope_conditions(db, actor)
    if visible is None:
        return LeadDueCounts(late=0, today=0, upcoming=0)
    if project_id is not None:
        visible = [*visible, Lead.project_id == project_id]
    visible = [*visible, *_followup_range(followup_from, followup_to)]

    def count(due: str) -> int:
        stmt = select(func.count()).select_from(Lead).where(*visible, *_due_conditions(due))
        return int(db.scalar(stmt) or 0)

    return LeadDueCounts(late=count("late"), today=count("today"), upcoming=count("upcoming"))


def lead_status_counts(db: Session, *, actor: User, project_id: uuid.UUID | None = None) -> LeadStatusCounts:
    """How many leads the caller sees in every status. Old status words count under their current name."""
    visible = lead_scope_conditions(db, actor)
    if visible is None:
        return LeadStatusCounts(total=0, by_status={})
    if project_id is not None:
        visible = [*visible, Lead.project_id == project_id]
    by_status: dict[str, int] = {}
    rows = db.execute(select(Lead.status, func.count()).where(*visible).group_by(Lead.status)).all()
    for status, count in rows:
        key = normalize_status(status)
        by_status[key] = by_status.get(key, 0) + int(count)
    waiting = 0
    if ASSIGN_PERMISSION in get_permission_keys(db, actor.id):
        waiting = int(db.scalar(select(func.count()).select_from(Lead).where(*visible, _waiting(db, actor))) or 0)
    return LeadStatusCounts(total=sum(by_status.values()), by_status=by_status, waiting=waiting)


def list_assignees(db: Session, *, actor: User, company_id: uuid.UUID | None = None) -> LeadAssigneeList:
    """People a lead can be given to: active salespeople of the business that the caller may manage."""
    scope = resolve_record_scope(db, actor)
    company = scope.company_id or company_id
    if company is None:
        return LeadAssigneeList(items=[])
    people = [
        user
        for user in users_with_permission(db, "leads.work", company)
        if user.is_active and record_is_in_scope(scope, owner_id=user.id, company_id=company)
    ]
    people.sort(key=lambda user: user.full_name.lower())
    today = datetime.now(IST).date()
    return LeadAssigneeList(
        items=[
            LeadAssignee(
                id=str(user.id),
                full_name=user.full_name,
                is_away=user.away_until is not None and user.away_until >= today,
            )
            for user in people
        ]
    )


def get_lead(db: Session, *, actor: User, lead_id: uuid.UUID) -> Lead:
    return _visible(db, actor, lead_id)


def _ensure_owner_on_project(db: Session, *, project_id: uuid.UUID, owner_id: uuid.UUID, actor: User) -> None:
    """A person sees leads only on their projects, so a lead must never go to someone who is not on its project."""
    owner = db.get(User, owner_id)
    if owner is not None and not sees_whole_business(owner):
        ensure_project_member(db, project_id=project_id, user_id=owner_id, assigned_by_id=actor.id)


def create_lead(
    db: Session,
    *,
    actor: User,
    payload: CreateLeadRequest,
    ip_address: str | None,
    imported: bool = False,
    from_website: bool = False,
) -> Lead:
    mobile = _clean_mobile(payload.mobile, "mobile")
    if mobile is None:
        raise _validation("mobile", "REQUIRED", "Mobile is required.")
    alternate = _clean_mobile(payload.alternate_mobile, "alternate_mobile")
    company_id = _company_id_for_create(db, actor, payload.company_id)
    owner_id = actor.id if payload.owner_id is None else payload.owner_id
    if payload.share_in_turn and payload.owner_id is None and payload.project_id is not None:
        if ASSIGN_PERMISSION not in get_permission_keys(db, actor.id):
            raise AppError(ErrorCode.FORBIDDEN, "You cannot assign leads to other users.", 403)
        lock_company(db, company_id)
        chosen = _project_for_lead(db, actor, company_id, payload.project_id, required=True)
        # Nobody at work on the project: it waits with the person who adds it.
        owner_id = (None if chosen is None else next_salesperson(db, chosen)) or actor.id
    if payload.owner_id is None and actor.company_id != company_id:
        raise _validation("owner_id", "REQUIRED", "Owner is required.")
    if not from_website:
        _owner_for_company(db, actor, owner_id, company_id, reassigning=owner_id != actor.id)
    require_project = not sees_whole_business(actor)
    project = (
        db.get(Project, payload.project_id)
        if from_website
        else _project_for_lead(db, actor, company_id, payload.project_id, required=require_project)
    )
    extras = normalize_extra_values(
        db,
        None if project is None else project.id,
        payload.extra_values,
        # A visitor of the website cannot know the fields of the project.
        require_required=not from_website,
    )
    project_id_for_stage = None if project is None else project.id
    status_key = (
        entry_stage_key(db, project_id_for_stage)
        if payload.status is None
        else assert_stage_key(db, project_id_for_stage, payload.status)
    )
    lock_company(db, company_id)
    if not payload.allow_duplicate:
        check_duplicate_mobile(db, actor, company_id=company_id, mobile=mobile)
    if owner_id != actor.id and project is not None:
        _ensure_owner_on_project(db, project_id=project.id, owner_id=owner_id, actor=actor)
    now = datetime.now(UTC)
    if project is not None and (imported or owner_id != actor.id):
        # Given to them, not typed in by them: they have had their turn.
        mark_lead_turn(db, project_id=project.id, user_id=owner_id, at=now)
    lead = Lead(
        company_id=company_id,
        project_id=None if project is None else project.id,
        lead_number=_next_lead_number(db, company_id, project),
        full_name=payload.full_name,
        mobile=mobile,
        alternate_mobile=alternate,
        email=payload.email,
        company_name=payload.company_name,
        city=payload.city,
        address=payload.address,
        requirement=payload.requirement,
        expected_value=payload.expected_value,
        order_amount=payload.order_amount,
        enquiry_date=payload.enquiry_date,
        reference_name=payload.reference_name,
        call_summary=payload.call_summary,
        lead_source=payload.lead_source,
        owner_id=owner_id,
        owner_since=now,
        created_by_id=actor.id,
        status=status_key,
        priority=payload.priority,
        plan_step=(payload.plan_step or "Day 1").strip()[:40] or "Day 1",
        next_followup_at=payload.next_followup_at,
        extra_values=extras or None,
        is_deleted=False,
        created_at=now,
        updated_at=now,
    )
    if is_won_stage(db, project_id_for_stage, status_key):
        # Added as already won (usually an import): count it on its own date, not today.
        won_on = now if payload.enquiry_date is None else min(now, lead_day_moment(payload.enquiry_date))
        mark_lead_outcome(lead, won=True, now=won_on)
    db.add(lead)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        detail = str(getattr(exc, "orig", exc))
        if "uq_leads_company_lead_number" in detail or "lead_number" in detail.lower():
            raise AppError(
                ErrorCode.CONFLICT,
                "Lead number conflict — retry import. If it keeps failing, contact support.",
                409,
            ) from None
        raise AppError(ErrorCode.CONFLICT, "Lead could not be saved.", 409) from None
    record_audit(
        db,
        action="lead_created",
        actor_id=None if from_website else actor.id,
        target_type="lead",
        target_id=lead.id,
        context={
            "lead_number": lead.lead_number,
            "company_id": str(company_id),
            "owner_id": str(owner_id),
            "status": lead.status,
            "imported": imported,
            "from_website": from_website,
        },
        ip_address=ip_address,
    )
    # An import sends one message for all its leads.
    if owner_id != actor.id and not imported:
        where = "" if project is None else f" on {project.name}"
        came = " from the website" if from_website else ""
        notify(db, user_id=owner_id, kind=NEW_LEAD, text=f"New lead{came}: {lead_name(lead)}{where}.", lead=lead)
    first_note = (payload.call_summary or "").strip()
    if first_note:
        db.add(
            LeadCall(
                lead_id=lead.id,
                user_id=actor.id,
                outcome="connected",
                summary=first_note,
                is_imported=imported,
                created_at=now,
            )
        )
    db.commit()
    db.refresh(lead)
    log_event(logger, "lead_created", actor_id=str(actor.id), lead_id=str(lead.id))
    return lead


def record_repeat_enquiry(
    db: Session,
    *,
    actor: User | None,
    lead: Lead,
    asked_on: date,
    source: str | None,
    requirement: str | None,
    ip_address: str | None,
) -> bool:
    """A customer who is already a lead asked again: write it down and bring the follow-up to today.

    Only a date later than the last known enquiry counts, so uploading the same file twice changes nothing.
    On the website (no actor) a different message on the same day counts too.
    """
    now = datetime.now(UTC)
    today = now.astimezone(IST).date()
    known = lead.enquiry_date or lead.created_at.astimezone(IST).date()
    earlier = db.scalars(
        select(AuditLog.context).where(
            AuditLog.action == "lead_enquired_again",
            AuditLog.target_type == "lead",
            AuditLog.target_id == lead.id,
        )
    ).all()
    dates = [date.fromisoformat(str(row["date"])) for row in earlier if row and row.get("date")]
    is_newer = max([known, *dates]) < asked_on <= today
    said = [lead.requirement, *(row.get("requirement") for row in earlier if row)]
    if not is_newer and (actor is not None or not requirement or requirement in said):
        return False
    record_audit(
        db,
        action="lead_enquired_again",
        actor_id=None if actor is None else actor.id,
        target_type="lead",
        target_id=lead.id,
        context={"date": asked_on.isoformat(), "source": source, "requirement": requirement},
        ip_address=ip_address,
    )
    if not is_closed_stage(db, lead.project_id, lead.status) and (
        lead.next_followup_at is None or lead.next_followup_at > now
    ):
        lead.next_followup_at = now
    lead.updated_at = now
    if actor is None or lead.owner_id != actor.id:
        notify(db, user_id=lead.owner_id, kind=ASKED_AGAIN, text=f"{lead_name(lead)} asked again.", lead=lead)
    db.commit()
    return True


_PLAIN_FIELDS = (
    "alternate_mobile",
    "email",
    "company_name",
    "city",
    "address",
    "requirement",
    "expected_value",
    "order_amount",
    "enquiry_date",
    "reference_name",
    "call_summary",
    "lead_source",
)
_UPDATE_FIELDS = (
    "full_name",
    "mobile",
    *_PLAIN_FIELDS,
    "project_id",
    "status",
    "priority",
    "plan_step",
    "next_followup_at",
    "extra_values",
    "owner_id",
)


def _json_value(value: Any) -> Any:
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, uuid.UUID | Decimal):
        return str(value)
    return value


def _apply_lead_update(
    db: Session,
    *,
    actor: User,
    lead: Lead,
    payload: UpdateLeadRequest,
    ip_address: str | None,
    now: datetime,
) -> bool:
    """Change the lead and write its history row. The caller commits. Returns False when nothing changed."""
    fields = payload.model_fields_set
    before = {name: getattr(lead, name) for name in _UPDATE_FIELDS}
    changes: dict[str, Any] = {}

    if "full_name" in fields:
        if payload.full_name is None:
            raise _validation("full_name", "REQUIRED", "Full name is required.")
        lead.full_name = payload.full_name
    if "mobile" in fields:
        mobile = _clean_mobile(payload.mobile, "mobile")
        if mobile is None:
            raise _validation("mobile", "REQUIRED", "Mobile is required.")
        if mobile != lead.mobile and not payload.allow_duplicate:
            lock_company(db, lead.company_id)
            check_duplicate_mobile(db, actor, company_id=lead.company_id, mobile=mobile, lead_id=lead.id)
        lead.mobile = mobile
    for name in _PLAIN_FIELDS:
        if name in fields:
            value = getattr(payload, name)
            setattr(lead, name, _clean_mobile(value, name) if name == "alternate_mobile" else value)
    old_requirement = before["requirement"] or ""
    if (lead.requirement or "").startswith(old_requirement):
        appended = (lead.requirement or "")[len(old_requirement) :].strip()
        if appended:
            changes["note"] = appended

    project_names: dict[uuid.UUID, str] = {}
    if "project_id" in fields and payload.project_id != lead.project_id:
        project = _project_for_lead(
            db,
            actor,
            lead.company_id,
            payload.project_id,
            required=not sees_whole_business(actor),
        )
        won = is_won_stage(db, lead.project_id, lead.status)
        lost = is_lost_stage(db, lead.project_id, lead.status)
        if lead.project_id is not None:
            project_names.update(project_names_for_leads(db, [lead]))
        lead.project_id = None if project is None else project.id
        # Every project has its own stages. Keep the outcome; a stage that is missing there becomes New.
        lead.status = equivalent_stage_key(db, lead.project_id, lead.status, won=won, lost=lost)
        if project is not None:
            project_names[project.id] = project.name
    if "status" in fields:
        if payload.status is None:
            raise _validation("status", "REQUIRED", "Status is required.")
        lead.status = assert_stage_key(db, lead.project_id, payload.status)
    if "priority" in fields:
        if payload.priority is None:
            raise _validation("priority", "REQUIRED", "Priority is required.")
        lead.priority = payload.priority
    if "plan_step" in fields:
        step = (payload.plan_step or "").strip()
        if not step or len(step) > 40:
            raise _validation("plan_step", "INVALID", "Plan step must be 1–40 characters.")
        lead.plan_step = step
    if "next_followup_at" in fields:
        # Null clears the due date (Skip on Follow-ups).
        lead.next_followup_at = payload.next_followup_at
    elif "status" in fields and is_closed_stage(db, lead.project_id, lead.status):
        # Lost/won leave the reminder queue unless the caller set a new date (reopen).
        lead.next_followup_at = None
    if "extra_values" in fields:
        extras = normalize_extra_values(db, lead.project_id, payload.extra_values, require_required=True)
        lead.extra_values = extras or None
    if "owner_id" in fields:
        if payload.owner_id is None:
            raise _validation("owner_id", "REQUIRED", "Owner is required.")
        if payload.owner_id != lead.owner_id:
            _owner_for_company(db, actor, payload.owner_id, lead.company_id, reassigning=True)
            set_owner(lead, payload.owner_id, now)
            if lead.owner_id != actor.id:
                notify(db, user_id=lead.owner_id, kind=MOVED, text=f"{lead_name(lead)} is yours now.", lead=lead)
    if lead.project_id is not None and (lead.owner_id != before["owner_id"] or lead.project_id != before["project_id"]):
        _ensure_owner_on_project(db, project_id=lead.project_id, owner_id=lead.owner_id, actor=actor)

    changed = [name for name in _UPDATE_FIELDS if getattr(lead, name) != before[name]]
    if not changed:
        return False
    if "status" in changed or "project_id" in changed:
        mark_lead_outcome(lead, won=is_won_stage(db, lead.project_id, lead.status), now=now)
    for name in ("status", "priority", "plan_step", "next_followup_at", "order_amount", "project_id"):
        if name in changed:
            changes[name] = {"from": _json_value(before[name]), "to": _json_value(getattr(lead, name))}
    if "project_id" in changed:
        changes["project_id"]["from_name"] = project_names.get(before["project_id"])
        changes["project_id"]["to_name"] = None if lead.project_id is None else project_names.get(lead.project_id)
    context: dict[str, Any] = {"fields": changed, "changes": changes}
    if "owner_id" in changed:
        names = user_names(db, {before["owner_id"], lead.owner_id})
        changes["owner_id"] = owner_change(names, before["owner_id"], lead.owner_id)
        context["owner_id"] = str(lead.owner_id)
    lead.updated_at = now
    record_audit(
        db,
        action="lead_updated",
        actor_id=actor.id,
        target_type="lead",
        target_id=lead.id,
        context=context,
        ip_address=ip_address,
    )
    return True


def update_lead(
    db: Session,
    *,
    actor: User,
    lead_id: uuid.UUID,
    payload: UpdateLeadRequest,
    ip_address: str | None,
) -> Lead:
    if not payload.model_fields_set - {"allow_duplicate"}:
        raise _validation("request", "REQUIRED", "Provide at least one field to update.")
    lead = _visible(db, actor, lead_id)
    changed = _apply_lead_update(
        db, actor=actor, lead=lead, payload=payload, ip_address=ip_address, now=datetime.now(UTC)
    )
    db.commit()
    db.refresh(lead)
    if changed:
        log_event(logger, "lead_updated", actor_id=str(actor.id), lead_id=str(lead.id))
    return lead


def delete_lead(
    db: Session,
    *,
    actor: User,
    lead_id: uuid.UUID,
    ip_address: str | None,
) -> Lead:
    lead = _visible(db, actor, lead_id)
    lead.is_deleted = True
    lead.updated_at = datetime.now(UTC)
    record_audit(
        db,
        action="lead_deleted",
        actor_id=actor.id,
        target_type="lead",
        target_id=lead.id,
        context={"lead_number": lead.lead_number, "is_deleted": True},
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(lead)
    log_event(logger, "lead_deleted", actor_id=str(actor.id), lead_id=str(lead.id))
    return lead


def restore_lead(
    db: Session,
    *,
    actor: User,
    lead_id: uuid.UUID,
    allow_duplicate: bool,
    ip_address: str | None,
) -> Lead:
    """Bring a deleted lead back. Its stage or salesperson may be gone by now."""
    lead = db.get(Lead, lead_id)
    scope = resolve_record_scope(db, actor)
    if (
        lead is None
        or not lead.is_deleted
        or not record_is_in_scope(scope, owner_id=lead.owner_id, company_id=lead.company_id)
    ):
        raise _not_found()
    if not allow_duplicate:
        lock_company(db, lead.company_id)
        check_duplicate_mobile(db, actor, company_id=lead.company_id, mobile=lead.mobile, lead_id=lead.id)
    lead.status = equivalent_stage_key(
        db,
        lead.project_id,
        lead.status,
        won=lead.won_at is not None,
        lost=is_lost_stage(db, lead.project_id, lead.status),
    )
    now = datetime.now(UTC)
    mark_lead_outcome(lead, won=is_won_stage(db, lead.project_id, lead.status), now=now)
    owner = db.get(User, lead.owner_id)
    if (owner is None or not owner.is_active) and actor.company_id == lead.company_id:
        set_owner(lead, actor.id, now)
    lead.is_deleted = False
    lead.updated_at = now
    record_audit(
        db,
        action="lead_restored",
        actor_id=actor.id,
        target_type="lead",
        target_id=lead.id,
        context={"lead_number": lead.lead_number},
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(lead)
    log_event(logger, "lead_restored", actor_id=str(actor.id), lead_id=str(lead.id))
    return lead


def list_lead_activity(
    db: Session,
    *,
    actor: User,
    lead_id: uuid.UUID,
    limit: int = 50,
) -> LeadActivityList:
    _visible(db, actor, lead_id)
    rows = db.scalars(
        select(AuditLog)
        .where(AuditLog.target_type == "lead", AuditLog.target_id == lead_id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    ).all()
    names = user_names(db, {row.actor_id for row in rows if row.actor_id is not None} | owner_ids_in(rows))
    items = [
        LeadActivityItem(
            id=str(row.id),
            action=row.action,
            actor_name=names.get(row.actor_id, "System") if row.actor_id else "System",
            at=row.created_at,
            message=activity_message(row.action, row.context, names),
        )
        for row in rows
    ]
    return LeadActivityList(items=items)


def list_lead_calls(db: Session, *, actor: User, lead_id: uuid.UUID) -> LeadCallList:
    _visible(db, actor, lead_id)
    rows = db.execute(
        select(LeadCall, User.full_name)
        .outerjoin(User, User.id == LeadCall.user_id)
        .where(LeadCall.lead_id == lead_id)
        .order_by(LeadCall.created_at.desc())
    ).all()
    return LeadCallList(
        items=[
            LeadCallPublic(
                id=str(call.id),
                lead_id=str(call.lead_id),
                user_id=None if call.user_id is None else str(call.user_id),
                user_name=user_name or "Someone",
                outcome=call.outcome,
                summary=call.summary,
                is_imported=call.is_imported,
                created_at=call.created_at,
            )
            for call, user_name in rows
        ]
    )


def _note_texts(db: Session, lead: Lead) -> list[str]:
    """Imported call notes live on the lead and sometimes on a custom notes field."""

    texts: list[str] = []
    summary = (lead.call_summary or "").strip()
    if summary:
        texts.append(summary)
    extras = lead.extra_values if isinstance(lead.extra_values, dict) else {}
    if lead.project_id is None or not extras:
        return texts
    for field in active_fields_for_project(db, lead.project_id):
        label = field.label.strip().lower()
        if label not in _NOTE_LABELS and field.key not in _NOTE_KEYS:
            continue
        raw = extras.get(field.key)
        if raw is None:
            continue
        text = str(raw).strip()
        if text and text not in texts:
            texts.append(text)
    return texts


def _archive_previous_notes(db: Session, lead: Lead, *, skip: str | None) -> None:
    """Keep imported notes when a new call replaces the latest summary."""

    existing = {
        (row or "").strip() for row in db.scalars(select(LeadCall.summary).where(LeadCall.lead_id == lead.id)).all()
    }
    skip_text = (skip or "").strip()
    stamp = lead.created_at
    if lead.enquiry_date is not None:
        stamp = lead_day_moment(lead.enquiry_date)
    for note in _note_texts(db, lead):
        if note == skip_text or note in existing:
            continue
        db.add(
            LeadCall(
                lead_id=lead.id,
                user_id=lead.owner_id,
                outcome="connected",
                summary=note,
                is_imported=True,
                created_at=stamp,
            )
        )
        existing.add(text)


def create_lead_call(
    db: Session,
    *,
    actor: User,
    lead_id: uuid.UUID,
    payload: CreateLeadCallRequest,
    ip_address: str | None,
) -> LeadCallPublic:
    lead = _visible(db, actor, lead_id)
    if payload.outcome == "connected" and not payload.summary:
        raise _validation("summary", "REQUIRED", "Write what was said on this call.")
    now = datetime.now(UTC)
    _archive_previous_notes(db, lead, skip=payload.summary)
    call = LeadCall(
        lead_id=lead.id,
        user_id=actor.id,
        outcome=payload.outcome,
        summary=payload.summary,
        created_at=now,
    )
    db.add(call)
    # "No answer" is not news about the customer, so the last real note stays on the lead.
    if payload.summary and payload.outcome == "connected":
        lead.call_summary = payload.summary
    lead.updated_at = now
    record_audit(
        db,
        action="lead_call_logged",
        actor_id=actor.id,
        target_type="lead",
        target_id=lead.id,
        context={"outcome": payload.outcome, "summary": payload.summary},
        ip_address=ip_address,
    )
    also = payload.model_dump(include={"next_followup_at", "plan_step", "status", "order_amount"}, exclude_unset=True)
    if also:
        _apply_lead_update(
            db, actor=actor, lead=lead, payload=UpdateLeadRequest(**also), ip_address=ip_address, now=now
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        logger.exception("lead_call_save_failed", extra={"lead_id": str(lead_id)})
        raise AppError(
            ErrorCode.CONFLICT,
            "This call could not be saved. Try again.",
            409,
        ) from None
    db.refresh(call)
    return LeadCallPublic(
        id=str(call.id),
        lead_id=str(call.lead_id),
        user_id=str(actor.id),
        user_name=actor.full_name,
        outcome=call.outcome,
        summary=call.summary,
        is_imported=call.is_imported,
        created_at=call.created_at,
    )
