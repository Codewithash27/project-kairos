"""Leads from the form a business puts on its website. Nobody is signed in here."""

import hashlib
import hmac
import logging
import secrets
import time
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access.rbac import has_permission, is_platform_admin
from app.audit.service import record_audit
from app.common.exceptions import AppError, ErrorCode
from app.core.config import get_settings
from app.core.logging import log_event
from app.core.rate_limit import limiter
from app.leads.models import Lead
from app.leads.outcome import IST
from app.leads.schemas import CreateLeadRequest
from app.leads.service import create_lead, lock_company, record_repeat_enquiry
from app.notifications.service import WAITING, lead_name, notify
from app.organization.models import ACTIVE, Company, Project
from app.public_forms.schemas import ProjectForm, PublicEnquiry, PublicForm, SetProjectForm
from app.team.service import next_salesperson, project_ids_for_member, team_managers
from app.users.models import User

logger = logging.getLogger("app.public_forms")

SOURCE = "Website"
# Faster than this is a program, older than this is an old copy of the page.
_FASTEST_SECONDS = 3
_TOKEN_SECONDS = 24 * 60 * 60


def _gone() -> AppError:
    return AppError(ErrorCode.NOT_FOUND, "This form is not open any more.", 404)


def _open_project(db: Session, key: str) -> tuple[Project, Company]:
    row = db.execute(
        select(Project, Company)
        .join(Company, Company.id == Project.company_id)
        .where(
            Project.form_key == key,
            Project.form_is_on.is_(True),
            Project.status == ACTIVE,
            Company.status == ACTIVE,
        )
    ).first()
    if row is None:
        raise _gone()
    return row[0], row[1]


def _sign(key: str, issued: str) -> str:
    secret = get_settings().jwt_secret.encode()
    return hmac.new(secret, f"public-form:{key}:{issued}".encode(), hashlib.sha256).hexdigest()


def _token_age(key: str, token: str) -> float:
    issued, _, signature = token.partition(".")
    if not issued.isascii() or not issued.isdigit() or not hmac.compare_digest(_sign(key, issued), signature):
        raise AppError(ErrorCode.INVALID_OR_EXPIRED_TOKEN, "Open the page again and send the form once more.", 400)
    return time.time() - int(issued)


def open_form(db: Session, key: str) -> PublicForm:
    project, company = _open_project(db, key)
    issued = str(int(time.time()))
    return PublicForm(project_name=project.name, company_name=company.name, token=f"{issued}.{_sign(key, issued)}")


def _limit(key: str, ip_address: str | None) -> None:
    if not get_settings().rate_limit_enabled:
        return
    limiter.check(f"public-form:{key}:{ip_address or 'unknown'}", 10, 10 * 60)
    limiter.check(f"public-form:{key}", 200, 60 * 60)


def save_enquiry(db: Session, key: str, payload: PublicEnquiry, ip_address: str | None) -> None:
    """Says thank you in every case that is not the visitor's mistake: a stranger must not learn who is a customer."""
    project, _company = _open_project(db, key)
    _limit(key, ip_address)
    age = _token_age(key, payload.token)
    if age > _TOKEN_SECONDS:
        raise AppError(ErrorCode.INVALID_OR_EXPIRED_TOKEN, "Open the page again and send the form once more.", 400)
    if payload.website or age < _FASTEST_SECONDS:
        log_event(logger, "public_form_spam_dropped", project_id=str(project.id))
        return
    managers = team_managers(db, project.company_id)
    on_project = [user for user in managers if project.id in project_ids_for_member(db, user.id)]
    keeper = next(iter(on_project or managers), None)
    if keeper is None:
        raise _gone()

    lock_company(db, project.company_id)
    existing = db.scalar(
        select(Lead)
        .where(Lead.company_id == project.company_id, Lead.is_deleted.is_(False), Lead.mobile == payload.mobile)
        .order_by(Lead.created_at.desc())
        .limit(1)
    )
    today = datetime.now(UTC).astimezone(IST).date()
    if existing is not None:
        record_repeat_enquiry(
            db,
            actor=None,
            lead=existing,
            asked_on=today,
            source=SOURCE,
            requirement=payload.requirement,
            ip_address=ip_address,
        )
        return
    salesperson = next_salesperson(db, project)
    lead = create_lead(
        db,
        actor=keeper,
        payload=CreateLeadRequest(
            full_name=payload.full_name,
            mobile=payload.mobile,
            email=payload.email,
            requirement=payload.requirement,
            lead_source=SOURCE,
            enquiry_date=today,
            project_id=project.id,
            owner_id=salesperson or keeper.id,
            next_followup_at=datetime.now(UTC),
        ),
        ip_address=ip_address,
        from_website=True,
    )
    if salesperson is None:
        for user in on_project or managers:
            notify(
                db,
                user_id=user.id,
                kind=WAITING,
                text=f"{lead_name(lead)} from the website is waiting. Nobody on {project.name} can take it now.",
                lead=lead,
            )
        db.commit()


def _managed_project(db: Session, actor: User, project_id: uuid.UUID) -> Project:
    if not has_permission(actor, "team.manage"):
        raise AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)
    project = db.get(Project, project_id)
    if (
        project is None
        or project.status != ACTIVE
        or not (
            is_platform_admin(actor)
            or (actor.company_id == project.company_id and project.id in project_ids_for_member(db, actor.id))
        )
    ):
        raise AppError(ErrorCode.NOT_FOUND, "Project not found.", 404)
    return project


def get_project_form(db: Session, actor: User, project_id: uuid.UUID) -> ProjectForm:
    project = _managed_project(db, actor, project_id)
    return ProjectForm(is_on=project.form_is_on, key=project.form_key)


def set_project_form(
    db: Session, actor: User, project_id: uuid.UUID, payload: SetProjectForm, ip_address: str | None
) -> ProjectForm:
    project = _managed_project(db, actor, project_id)
    if payload.new_link or (payload.is_on and project.form_key is None):
        project.form_key = secrets.token_urlsafe(18)
    project.form_is_on = payload.is_on
    record_audit(
        db,
        action="project_form_changed",
        actor_id=actor.id,
        target_type="project",
        target_id=project.id,
        context={"is_on": payload.is_on, "new_link": payload.new_link},
        ip_address=ip_address,
    )
    db.commit()
    return ProjectForm(is_on=project.form_is_on, key=project.form_key)
