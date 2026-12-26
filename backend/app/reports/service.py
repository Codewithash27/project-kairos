"""Owner reports built from leads and their status history (audit log).

Definitions for a period [start, end):
* Leads      – leads whose enquiry date (or added date) falls in the period.
* Qualified  – leads that reached Qualified or Won in the period.
* Converted  – leads won in the period (lead.won_at), whenever they were added.
* Revenue    – order amount (or expected value when no order amount) of converted leads.
* Conversion – of the leads added in the period, the share that is won now. Never above 100%.
People are credited by lead.won_by_id: a handover later does not move old revenue.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access.rbac import has_permission
from app.access.scope import resolve_record_scope
from app.audit.models import AuditLog
from app.common.exceptions import AppError, ErrorCode
from app.kpis.service import IST, _companies, _is_won, _lead_on, _local_day, _role, _selected_range, _stage_flags
from app.leads.models import Lead
from app.leads.schemas import normalize_status
from app.organization.models import ACTIVE, Company, Project
from app.reports.schemas import ReportData, ReportPersonRow, ReportProjectRow, ReportTotals, ReportTrendPoint
from app.users.models import User

QUALIFIED_UP = {"qualified", "won"}


@dataclass
class _LeadFacts:
    lead: Lead
    lead_day: date
    qualified_day: date | None
    won_day: date | None
    amount: Decimal


def _forbidden() -> AppError:
    return AppError(ErrorCode.FORBIDDEN, "Reports are for business owners and admins.", 403)


def _status_history(db: Session, lead_ids: list[uuid.UUID], end: datetime) -> dict[uuid.UUID, list[tuple[date, str]]]:
    """Every status change per lead before `end`, oldest first, as (IST day, new status)."""

    history: dict[uuid.UUID, list[tuple[date, str]]] = defaultdict(list)
    if not lead_ids:
        return history
    rows = db.scalars(
        select(AuditLog)
        .where(
            AuditLog.action == "lead_updated",
            AuditLog.target_type == "lead",
            AuditLog.target_id.in_(lead_ids),
            AuditLog.created_at < end,
        )
        .order_by(AuditLog.created_at.asc())
    ).all()
    for row in rows:
        status = ((row.context or {}).get("changes") or {}).get("status") or {}
        target = status.get("to")
        if target and row.target_id is not None:
            history[row.target_id].append((_local_day(row.created_at).date(), normalize_status(str(target))))
    return history


def _facts(lead: Lead, changes: list[tuple[date, str]], stages: dict) -> _LeadFacts:
    lead_day = _lead_on(lead)
    current = normalize_status(lead.status)
    won_now = _is_won(lead, stages)

    qualified_day = next((day for day, status in changes if status in QUALIFIED_UP), None)
    if qualified_day is None and (current in QUALIFIED_UP or won_now):
        qualified_day = lead_day

    won_day: date | None = None
    if won_now:
        won_day = lead_day if lead.won_at is None else _local_day(lead.won_at).date()

    raw = lead.order_amount if lead.order_amount is not None else lead.expected_value
    return _LeadFacts(lead, lead_day, qualified_day, won_day, Decimal(raw) if raw is not None else Decimal("0"))


def _in(day: date | None, start: date, end: date) -> bool:
    return day is not None and start <= day < end


def _totals(facts: list[_LeadFacts], start: date, end: date) -> ReportTotals:
    leads = sum(1 for f in facts if _in(f.lead_day, start, end))
    qualified = sum(1 for f in facts if _in(f.qualified_day, start, end))
    won = [f for f in facts if _in(f.won_day, start, end)]
    revenue = sum((f.amount for f in won), Decimal("0"))
    added_and_won = sum(1 for f in facts if f.won_day is not None and _in(f.lead_day, start, end))
    return ReportTotals(
        leads=leads,
        qualified=qualified,
        converted=len(won),
        revenue=float(revenue),
        avg_deal=float(revenue / len(won)) if won else 0.0,
        conversion=round(added_and_won / leads * 100, 1) if leads else 0.0,
    )


def _trend(facts: list[_LeadFacts], start: date, end: date) -> tuple[str, list[ReportTrendPoint]]:
    days = (end - start).days
    step = 1 if days <= 45 else 7
    bucket = "day" if step == 1 else "week"
    points: list[ReportTrendPoint] = []
    cursor = start
    while cursor < end:
        nxt = min(cursor + timedelta(days=step), end)
        won = [f for f in facts if _in(f.won_day, cursor, nxt)]
        label = cursor.strftime("%d %b") if step == 1 else f"{cursor.strftime('%d %b')}"
        points.append(
            ReportTrendPoint(
                label=label.lstrip("0"),
                start=cursor.isoformat(),
                revenue=float(sum((f.amount for f in won), Decimal("0"))),
                converted=len(won),
            )
        )
        cursor = nxt
    return bucket, points


def build_report(
    db: Session,
    *,
    actor: User,
    company_id: uuid.UUID | None,
    date_from: date | None,
    date_to: date | None,
    now: datetime | None = None,
) -> ReportData:
    role = _role(actor)
    # Reports show a whole business, so they need the permission and whole-business scope.
    if not has_permission(actor, "reports.read") or role not in {"owner", "admin"}:
        raise _forbidden()

    range_start, range_end, _today = _selected_range(date_from, date_to, now)
    start, end = range_start.date(), range_end.date()
    length = end - start
    prev_start, prev_end = start - length, start

    companies = _companies(db) if role == "admin" else []
    if role == "admin":
        chosen = company_id or (uuid.UUID(companies[0].id) if companies else None)
    else:
        scope = resolve_record_scope(db, actor)
        chosen = scope.company_id
    company = db.get(Company, chosen) if chosen else None
    if company is None or company.status != ACTIVE:
        if role == "admin" and not companies:
            company = None
        else:
            raise AppError(ErrorCode.VALIDATION_ERROR, "Choose a business.", 422)

    projects = (
        list(db.scalars(select(Project).where(Project.company_id == company.id).order_by(Project.name)).all())
        if company
        else []
    )
    project_ids = [project.id for project in projects]
    leads = (
        list(
            db.scalars(
                select(Lead).where(
                    Lead.company_id == company.id,
                    Lead.is_deleted.is_(False),
                )
            ).all()
        )
        if company
        else []
    )
    stages = _stage_flags(db, set(project_ids))
    history = _status_history(db, [lead.id for lead in leads], datetime(end.year, end.month, end.day, tzinfo=IST))
    facts = [_facts(lead, history.get(lead.id, []), stages) for lead in leads]

    project_rows: list[ReportProjectRow] = []
    # Closing a project does not undo its sales: it stays in the report while it has numbers.
    # Leads without a project get their own row, so the rows always add up to the total.
    groups: list[tuple[uuid.UUID | None, str, bool]] = [
        (project.id, project.name, project.status == ACTIVE) for project in projects
    ]
    for project_id, name, active in [*groups, (None, "No project", False)]:
        totals = _totals([f for f in facts if f.lead.project_id == project_id], start, end)
        if not active and not (totals.leads or totals.qualified or totals.converted):
            continue
        project_rows.append(
            ReportProjectRow(
                project_id=None if project_id is None else str(project_id),
                name=name,
                is_active=active,
                leads=totals.leads,
                qualified=totals.qualified,
                converted=totals.converted,
                revenue=totals.revenue,
                conversion=totals.conversion,
            )
        )
    project_rows.sort(key=lambda row: (-row.revenue, -row.converted, -row.leads, row.name.lower()))

    added_by: dict[uuid.UUID | None, list[_LeadFacts]] = defaultdict(list)
    won_by: dict[uuid.UUID | None, list[_LeadFacts]] = defaultdict(list)
    for f in facts:
        if _in(f.lead_day, start, end):
            added_by[f.lead.owner_id].append(f)
        if _in(f.won_day, start, end):
            won_by[f.lead.won_by_id].append(f)
    person_ids = [*added_by, *(person for person in won_by if person not in added_by)]
    known = [person for person in person_ids if person is not None]
    names = (
        {user.id: user.full_name for user in db.scalars(select(User).where(User.id.in_(known))).all()} if known else {}
    )
    people: list[ReportPersonRow] = [
        ReportPersonRow(
            user_id=None if person is None else str(person),
            name="Former member" if person is None else names.get(person, "Former member"),
            leads=len(added_by.get(person, [])),
            converted=len(won_by.get(person, [])),
            revenue=float(sum((f.amount for f in won_by.get(person, [])), Decimal("0"))),
        )
        for person in person_ids
    ]
    people.sort(key=lambda row: (-row.revenue, -row.converted, -row.leads, row.name.lower()))

    bucket, trend = _trend(facts, start, end)
    return ReportData(
        date_from=start.isoformat(),
        date_to=(end - timedelta(days=1)).isoformat(),
        previous_from=prev_start.isoformat(),
        previous_to=(prev_end - timedelta(days=1)).isoformat(),
        company_id=str(company.id) if company else None,
        company_name=company.name if company else None,
        bucket=bucket,
        totals=_totals(facts, start, end),
        previous=_totals(facts, prev_start, prev_end),
        projects=project_rows,
        people=people,
        trend=trend,
        companies=companies,
    )
