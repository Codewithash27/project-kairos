"""Team board: assign projects to owners / salespeople, add reps, move leads."""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import ColumnElement, and_, delete, exists, func, not_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.access.rbac import has_permission, is_platform_admin, users_with_permission
from app.audit.service import record_audit
from app.auth.tokens import revoke_all_refresh_tokens
from app.common.exceptions import AppError, ErrorCode
from app.core.logging import log_event
from app.core.security import hash_password
from app.leads.history import share_leads
from app.leads.models import Lead, LeadCall
from app.leads.outcome import IST, closed_lead_condition
from app.organization.models import ACTIVE, Company, Project, ProjectMember
from app.roles.models import Role, UserRole
from app.roles.service import RoleName, get_role_by_name, grantable_keys
from app.team.schemas import (
    CreateSalespersonRequest,
    MoveLeadsRequest,
    MoveLeadsResult,
    SetAssignmentRequest,
    ShareWaitingResult,
    TeamAssignment,
    TeamBoardData,
    TeamCompany,
    TeamLeadCount,
    TeamPerson,
    TeamProject,
    TeamRoleOption,
    UpdateOwnMobileRequest,
    UpdateSalespersonRequest,
)
from app.users.models import User
from app.users.service import _password_error

logger = logging.getLogger("app.team")


def _forbidden() -> AppError:
    return AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)


def _validation(field: str, code: str, message: str) -> AppError:
    return AppError(
        ErrorCode.VALIDATION_ERROR,
        message,
        422,
        details=[{"field": field, "code": code, "message": message}],
    )


def _role_names(user: User) -> set[str]:
    return {link.role.name for link in user.user_roles}


def _primary_role(user: User) -> str:
    """Display label only (not used for access)."""
    names = _role_names(user)
    for name in (RoleName.SUPER_ADMIN, RoleName.BUSINESS_OWNER, RoleName.SALESPERSON):
        if name in names:
            return name
    return next(iter(sorted(names)), "UNKNOWN")


def _is_platform(user: User) -> bool:
    return is_platform_admin(user)


def manages_team(user: User) -> bool:
    """Runs a business's team (assigns salespeople). The platform admin uses the platform board instead."""
    return has_permission(user, "team.manage") and not is_platform_admin(user)


def _works_leads(user: User) -> bool:
    return has_permission(user, "leads.work")


def _person(user: User, company_name: str | None = None) -> TeamPerson:
    role_ids = [link.role_id for link in user.user_roles]
    return TeamPerson(
        id=str(user.id),
        full_name=user.full_name,
        email=user.email,
        mobile=user.mobile,
        role=_primary_role(user),
        company_id=None if user.company_id is None else str(user.company_id),
        company_name=company_name,
        role_id=str(role_ids[0]) if len(role_ids) == 1 else None,
        works_leads=_works_leads(user),
        away_until=user.away_until if user.away_until and user.away_until >= datetime.now(IST).date() else None,
    )


def team_managers(db: Session, company_id: uuid.UUID | None = None) -> list[User]:
    """People who run a business's team (Business Owners today)."""
    return [user for user in users_with_permission(db, "team.manage", company_id) if not is_platform_admin(user)]


def _lead_workers(db: Session, company_id: uuid.UUID | None = None) -> list[User]:
    """People who can own leads (Salespeople today)."""
    return users_with_permission(db, "leads.work", company_id)


def _is_team_member(user: User) -> bool:
    """Someone the owner runs: in the business, not another manager, not the platform admin."""
    return not manages_team(user) and not is_platform_admin(user)


def _team_members(db: Session, company_id: uuid.UUID) -> list[User]:
    """Active people in the business the owner manages (any role except owners)."""
    users = db.scalars(
        select(User)
        .where(User.company_id == company_id, User.is_active.is_(True))
        .options(selectinload(User.user_roles).selectinload(UserRole.role))
        .order_by(User.full_name)
    ).all()
    return [user for user in users if _is_team_member(user)]


def _role_options(db: Session, actor: User) -> list[Role]:
    """Roles the owner may give: Salesperson plus the business's custom roles they could have granted."""
    allowed = grantable_keys(db, actor)
    roles = db.scalars(
        select(Role)
        .where((Role.company_id == actor.company_id) | (Role.name == RoleName.SALESPERSON))
        .order_by(Role.company_id.is_not(None), Role.name)
    ).all()
    options = []
    for role in roles:
        if role.company_id is None:
            if role.name == RoleName.SALESPERSON:
                options.append(role)
            continue
        # A custom role set up by the platform admin may hold more than the owner could grant.
        if {grant.permission.key for grant in role.role_permissions} <= allowed:
            options.append(role)
    return options


def _pick_role(db: Session, actor: User, role_id: uuid.UUID | None) -> Role:
    if role_id is None:
        role = get_role_by_name(db, RoleName.SALESPERSON)
        if role is None:
            raise AppError(ErrorCode.INTERNAL_ERROR, "Salesperson role is missing.", 500)
        return role
    for role in _role_options(db, actor):
        if role.id == role_id:
            return role
    raise _validation("role_id", "UNKNOWN_ROLE", "Choose a role from your business.")


def _company_names(db: Session, company_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not company_ids:
        return {}
    rows = db.execute(select(Company.id, Company.name).where(Company.id.in_(company_ids))).all()
    return {company_id: name for company_id, name in rows}


def _assign_owners_to_project(
    db: Session,
    *,
    project: Project,
    actor_id: uuid.UUID,
    owner_ids: list[uuid.UUID] | None = None,
) -> None:
    owners = team_managers(db, project.company_id)
    if owner_ids is not None:
        wanted = set(owner_ids)
        owners = [owner for owner in owners if owner.id in wanted]
    existing = set(db.scalars(select(ProjectMember.user_id).where(ProjectMember.project_id == project.id)).all())
    now = datetime.now(UTC)
    for owner in owners:
        if owner.id in existing:
            continue
        db.add(
            ProjectMember(
                project_id=project.id,
                user_id=owner.id,
                assigned_by_id=actor_id,
                created_at=now,
            )
        )


def ensure_project_owners(db: Session, project: Project, actor_id: uuid.UUID) -> None:
    """Call after creating a project so business owners of that company can see it."""
    _assign_owners_to_project(db, project=project, actor_id=actor_id)


def project_ids_for_member(db: Session, user_id: uuid.UUID) -> set[uuid.UUID]:
    return set(db.scalars(select(ProjectMember.project_id).where(ProjectMember.user_id == user_id)).all())


def get_team_board(db: Session, actor: User, company_id: uuid.UUID | None = None) -> TeamBoardData:
    if _is_platform(actor):
        return _platform_board(db, actor, company_id)
    if manages_team(actor):
        return _owner_board(db, actor)
    raise _forbidden()


def _platform_board(db: Session, actor: User, company_id: uuid.UUID | None) -> TeamBoardData:
    companies = list(db.scalars(select(Company).where(Company.status == ACTIVE).order_by(Company.name)).all())
    if company_id is not None and not any(company.id == company_id for company in companies):
        raise _validation("company_id", "UNKNOWN_COMPANY", "Choose a business.")
    project_stmt = (
        select(Project, Company.name)
        .join(Company, Company.id == Project.company_id)
        .where(Project.status == ACTIVE)
        .order_by(Company.name, Project.name)
    )
    if company_id is not None:
        project_stmt = project_stmt.where(Project.company_id == company_id)
    project_rows = db.execute(project_stmt).all()
    owners = team_managers(db, company_id)
    owners = [owner for owner in owners if owner.company_id is not None]
    company_names = _company_names(db, {owner.company_id for owner in owners if owner.company_id})
    project_ids = [project.id for project, _ in project_rows]
    owner_ids = [owner.id for owner in owners]
    assignments: list[TeamAssignment] = []
    if project_ids and owner_ids:
        links = db.execute(
            select(ProjectMember.project_id, ProjectMember.user_id).where(
                ProjectMember.project_id.in_(project_ids),
                ProjectMember.user_id.in_(owner_ids),
            )
        ).all()
        assignments = [TeamAssignment(project_id=str(pid), user_id=str(uid)) for pid, uid in links]
    return TeamBoardData(
        mode="platform",
        companies=[TeamCompany(id=str(c.id), name=c.name) for c in companies],
        projects=[
            TeamProject(
                id=str(project.id),
                name=project.name,
                code=project.code,
                company_id=str(project.company_id),
                company_name=company_name,
            )
            for project, company_name in project_rows
        ],
        people=[_person(owner, company_names.get(owner.company_id) if owner.company_id else None) for owner in owners],
        assignments=assignments,
        lead_counts=[],
        viewer=_person(actor),
    )


def _owner_board(db: Session, actor: User) -> TeamBoardData:
    if actor.company_id is None:
        raise _forbidden()
    company = db.get(Company, actor.company_id)
    if company is None:
        raise _forbidden()
    member_ids = project_ids_for_member(db, actor.id)
    if not member_ids:
        projects = []
    else:
        projects = list(
            db.scalars(
                select(Project)
                .where(
                    Project.company_id == actor.company_id,
                    Project.status == ACTIVE,
                    Project.id.in_(member_ids),
                )
                .order_by(Project.name)
            ).all()
        )
    members = _team_members(db, actor.company_id)
    salespeople = [user for user in members if _works_leads(user)]
    project_ids = [project.id for project in projects]
    people_ids = [person.id for person in salespeople]
    assignments: list[TeamAssignment] = []
    if project_ids and people_ids:
        links = db.execute(
            select(ProjectMember.project_id, ProjectMember.user_id).where(
                ProjectMember.project_id.in_(project_ids),
                ProjectMember.user_id.in_(people_ids),
            )
        ).all()
        assignments = [TeamAssignment(project_id=str(pid), user_id=str(uid)) for pid, uid in links]
    lead_counts: list[TeamLeadCount] = []
    if project_ids:
        count_user_ids = people_ids + [actor.id]
        rows = db.execute(
            select(Lead.project_id, Lead.owner_id, func.count())
            .where(
                Lead.project_id.in_(project_ids),
                Lead.owner_id.in_(count_user_ids),
                Lead.is_deleted.is_(False),
            )
            .group_by(Lead.project_id, Lead.owner_id)
        ).all()
        lead_counts = [
            TeamLeadCount(project_id=str(project_id), user_id=str(owner_id), count=int(total))
            for project_id, owner_id, total in rows
        ]
    people = [_person(user, company.name) for user in members]
    return TeamBoardData(
        mode="owner",
        companies=[TeamCompany(id=str(company.id), name=company.name)],
        projects=[
            TeamProject(
                id=str(project.id),
                name=project.name,
                code=project.code,
                company_id=str(project.company_id),
                company_name=company.name,
            )
            for project in projects
        ],
        people=people,
        assignments=assignments,
        lead_counts=lead_counts,
        viewer=_person(actor, company.name),
        late_call_hours=company.late_call_hours,
        roles=[
            TeamRoleOption(id=str(role.id), name=role.name, is_system=role.company_id is None)
            for role in _role_options(db, actor)
        ],
    )


def lead_worker_ids(db: Session, company_id: uuid.UUID) -> set[uuid.UUID]:
    return {user.id for user in _lead_workers(db, company_id)}


def _salesperson_member_ids(db: Session, project_id: uuid.UUID, company_id: uuid.UUID) -> set[uuid.UUID]:
    member_ids = set(db.scalars(select(ProjectMember.user_id).where(ProjectMember.project_id == project_id)).all())
    return member_ids & lead_worker_ids(db, company_id)


def _at_work(db: Session, user_ids: set[uuid.UUID]) -> set[uuid.UUID]:
    today = datetime.now(IST).date()
    return user_ids - set(db.scalars(select(User.id).where(User.id.in_(user_ids), User.away_until >= today)).all())


def _transfer_project_leads(
    db: Session,
    *,
    project_id: uuid.UUID,
    company_id: uuid.UUID,
    from_owner_ids: set[uuid.UUID],
    to_owner_ids: set[uuid.UUID],
    actor_id: uuid.UUID,
    ip_address: str | None,
) -> int:
    """Share the project leads of the given owners between to_owner_ids. Returns count moved."""
    owners = from_owner_ids - to_owner_ids
    if not owners or not to_owner_ids:
        return 0
    leads = list(
        db.scalars(
            select(Lead)
            .where(
                Lead.project_id == project_id,
                Lead.company_id == company_id,
                Lead.owner_id.in_(owners),
                Lead.is_deleted.is_(False),
            )
            .order_by(closed_lead_condition(), Lead.created_at.desc(), Lead.id)
        ).all()
    )
    _deal_leads(db, project_id, leads, sorted(to_owner_ids), actor_id=actor_id, ip_address=ip_address)
    return len(leads)


def set_assignment(
    db: Session,
    actor: User,
    payload: SetAssignmentRequest,
    ip_address: str | None,
) -> tuple[TeamBoardData, int]:
    """Assign or remove a person on a project.

    For business owners managing salespeople: leads follow the handoff.
    - Assign Demo after Kunal was removed → Kunal's project leads move to Demo, or are shared if others are there.
    - Remove Kunal while Demo is the only remaining salesperson → same transfer.
    Returns (board, leads_moved).
    """
    project = db.get(Project, payload.project_id)
    if project is None or project.status != ACTIVE:
        raise _validation("project_id", "UNKNOWN_PROJECT", "Choose a project.")
    target = db.get(User, payload.user_id)
    if target is None or not target.is_active:
        raise _validation("user_id", "UNKNOWN_USER", "Choose a person.")
    target = db.scalars(
        select(User)
        .where(User.id == payload.user_id)
        .options(selectinload(User.user_roles).selectinload(UserRole.role))
    ).first()
    assert target is not None
    managing_sales = False

    if _is_platform(actor):
        if not manages_team(target):
            raise _validation("user_id", "NOT_OWNER", "Choose a business owner.")
        if target.company_id != project.company_id:
            raise _validation("user_id", "COMPANY_MISMATCH", "That owner belongs to a different business.")
    elif manages_team(actor):
        if actor.company_id is None or actor.company_id != project.company_id:
            raise _forbidden()
        if not _works_leads(target):
            raise _validation("user_id", "NOT_SALESPERSON", "Choose a salesperson.")
        if target.company_id != actor.company_id:
            raise _validation("user_id", "COMPANY_MISMATCH", "That person belongs to a different business.")
        # Owner should be assigned to the project (or have no memberships yet).
        owner_projects = project_ids_for_member(db, actor.id)
        if owner_projects and project.id not in owner_projects:
            raise _forbidden()
        managing_sales = True
    else:
        raise _forbidden()

    existing = db.get(ProjectMember, (project.id, target.id))
    leads_moved = 0
    if payload.assigned and existing is None:
        db.add(
            ProjectMember(
                project_id=project.id,
                user_id=target.id,
                assigned_by_id=actor.id,
                created_at=datetime.now(UTC),
            )
        )
        action = "project_member_assigned"
        if managing_sales:
            db.flush()
            remaining = _salesperson_member_ids(db, project.id, project.company_id)
            # Every project lead not held by an assigned salesperson is waiting for one: leads of
            # people taken off the project, of deleted people, or parked with the owner. They are
            # shared between everyone on the project, not all given to the person who just joined.
            holders = set(
                db.scalars(
                    select(Lead.owner_id)
                    .where(
                        Lead.project_id == project.id,
                        Lead.company_id == project.company_id,
                        Lead.is_deleted.is_(False),
                    )
                    .distinct()
                ).all()
            )
            orphaned = holders - remaining
            leads_moved = _transfer_project_leads(
                db,
                project_id=project.id,
                company_id=project.company_id,
                from_owner_ids=orphaned,
                to_owner_ids=_at_work(db, remaining),
                actor_id=actor.id,
                ip_address=ip_address,
            )
    elif not payload.assigned and existing is not None:
        db.delete(existing)
        action = "project_member_removed"
        if managing_sales:
            db.flush()
            remaining = _salesperson_member_ids(db, project.id, project.company_id)
            # With nobody left, the leads wait for the next person who joins the project.
            leads_moved = _transfer_project_leads(
                db,
                project_id=project.id,
                company_id=project.company_id,
                from_owner_ids={target.id},
                to_owner_ids=_at_work(db, remaining),
                actor_id=actor.id,
                ip_address=ip_address,
            )
    else:
        action = "project_member_unchanged"
    if action != "project_member_unchanged":
        record_audit(
            db,
            action=action,
            actor_id=actor.id,
            target_type="project",
            target_id=project.id,
            context={
                "user_id": str(target.id),
                "assigned": payload.assigned,
                "leads_moved": leads_moved,
            },
            ip_address=ip_address,
        )
        db.commit()
        log_event(
            logger,
            action,
            actor_id=str(actor.id),
            project_id=str(project.id),
            user_id=str(target.id),
            leads_moved=leads_moved,
        )
    company_filter = project.company_id if _is_platform(actor) else None
    return get_team_board(db, actor, company_filter), leads_moved


def create_salesperson(
    db: Session,
    actor: User,
    payload: CreateSalespersonRequest,
    ip_address: str | None,
) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    _password_error(payload.password)
    role = _pick_role(db, actor, payload.role_id)
    if db.scalar(select(User).where(User.email == payload.email)) is not None:
        raise AppError(ErrorCode.EMAIL_ALREADY_EXISTS, "An account with this email already exists.", 409)
    now = datetime.now(UTC)
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name,
        preferred_language="en",
        is_active=True,
        email_verified=False,
        session_version=1,
        company_id=actor.company_id,
        mobile=payload.mobile,
        created_at=now,
        updated_at=now,
    )
    user.user_roles.append(UserRole(role=role, created_at=now))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(ErrorCode.EMAIL_ALREADY_EXISTS, "An account with this email already exists.", 409) from None
    record_audit(
        db,
        action="salesperson_created",
        actor_id=actor.id,
        target_type="user",
        target_id=user.id,
        context={"company_id": str(actor.company_id), "mobile": payload.mobile, "role": role.name},
        ip_address=ip_address,
    )
    db.commit()
    log_event(logger, "salesperson_created", actor_id=str(actor.id), target_id=str(user.id))
    return get_team_board(db, actor)


def _check_role_change(db: Session, target: User, role: Role) -> None:
    """A person who still owns leads must keep a role that can own leads."""
    if any(grant.permission.key == "leads.work" for grant in role.role_permissions):
        return
    owned = (
        db.scalar(select(func.count()).select_from(Lead).where(Lead.owner_id == target.id, Lead.is_deleted.is_(False)))
        or 0
    )
    if int(owned) > 0:
        raise AppError(
            ErrorCode.CONFLICT,
            "This person still has leads. Move the leads first, or pick a role that can own leads.",
            409,
        )


def update_salesperson(
    db: Session,
    actor: User,
    user_id: uuid.UUID,
    payload: UpdateSalespersonRequest,
    ip_address: str | None,
) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    target = db.get(User, user_id)
    if target is None or not target.is_active or target.company_id != actor.company_id or not _is_team_member(target):
        raise AppError(ErrorCode.NOT_FOUND, "Salesperson not found.", 404)
    context: dict[str, str] = {"full_name": payload.full_name, "mobile": payload.mobile}
    if payload.role_id is not None and {link.role_id for link in target.user_roles} != {payload.role_id}:
        role = _pick_role(db, actor, payload.role_id)
        _check_role_change(db, target, role)
        now = datetime.now(UTC)
        target.user_roles.clear()
        db.flush()
        target.user_roles.append(UserRole(role=role, created_at=now))
        target.session_version += 1
        context["role"] = role.name
    target.full_name = payload.full_name
    target.mobile = payload.mobile
    target.updated_at = datetime.now(UTC)
    record_audit(
        db,
        action="salesperson_updated",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        context=context,
        ip_address=ip_address,
    )
    db.commit()
    log_event(logger, "salesperson_updated", actor_id=str(actor.id), target_id=str(target.id))
    return get_team_board(db, actor)


def update_own_mobile(
    db: Session,
    actor: User,
    payload: UpdateOwnMobileRequest,
    ip_address: str | None,
) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    actor.mobile = payload.mobile
    actor.updated_at = datetime.now(UTC)
    record_audit(
        db,
        action="mobile_updated",
        actor_id=actor.id,
        target_type="user",
        target_id=actor.id,
        context={"mobile": payload.mobile},
        ip_address=ip_address,
    )
    db.commit()
    log_event(logger, "mobile_updated", actor_id=str(actor.id))
    return get_team_board(db, actor)


def remove_salesperson(
    db: Session,
    actor: User,
    user_id: uuid.UUID,
    ip_address: str | None,
) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    target = db.get(User, user_id)
    if target is None or not target.is_active or target.company_id != actor.company_id or not _is_team_member(target):
        raise AppError(ErrorCode.NOT_FOUND, "Salesperson not found.", 404)
    lead_count = (
        db.scalar(select(func.count()).select_from(Lead).where(Lead.owner_id == target.id, Lead.is_deleted.is_(False)))
        or 0
    )
    if int(lead_count) > 0:
        raise AppError(
            ErrorCode.CONFLICT,
            "This salesperson still has leads. Move the leads, then delete them.",
            409,
        )
    now = datetime.now(UTC)
    db.execute(delete(ProjectMember).where(ProjectMember.user_id == target.id))
    target.is_active = False
    target.session_version += 1
    target.updated_at = now
    revoke_all_refresh_tokens(db, target.id, now)
    record_audit(
        db,
        action="salesperson_deleted",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        context={"email": target.email},
        ip_address=ip_address,
    )
    db.commit()
    log_event(logger, "salesperson_deleted", actor_id=str(actor.id), target_id=str(target.id))
    return get_team_board(db, actor)


def available_salespeople(db: Session, project: Project) -> list[uuid.UUID]:
    """Salespeople of the project who are at work today, whoever has waited longest first."""
    return in_turn(db, project.id, sorted(_at_work(db, _salesperson_member_ids(db, project.id, project.company_id))))


def next_salesperson(db: Session, project: Project) -> uuid.UUID | None:
    """Who gets the next new lead. None: nobody is there, so the lead waits with the business owner."""
    return next(iter(available_salespeople(db, project)), None)


def waiting_lead_condition(db: Session, company_id: uuid.UUID) -> ColumnElement[bool]:
    """Open project leads that no salesperson of that project holds."""
    held = exists().where(
        ProjectMember.project_id == Lead.project_id,
        ProjectMember.user_id == Lead.owner_id,
        ProjectMember.user_id.in_(lead_worker_ids(db, company_id)),
    )
    return and_(Lead.company_id == company_id, Lead.project_id.is_not(None), not_(held), not_(closed_lead_condition()))


def share_waiting_leads(
    db: Session, actor: User, project_id: uuid.UUID | None, ip_address: str | None
) -> ShareWaitingResult:
    """Give every waiting lead to the salespeople who are there now."""
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    mine = project_ids_for_member(db, actor.id)
    projects = db.scalars(
        select(Project).where(Project.company_id == actor.company_id, Project.status == ACTIVE, Project.id.in_(mine))
    ).all()
    shared = left = 0
    for project in projects:
        if project_id is not None and project.id != project_id:
            continue
        leads = list(
            db.scalars(
                select(Lead)
                .where(
                    waiting_lead_condition(db, actor.company_id),
                    Lead.project_id == project.id,
                    Lead.is_deleted.is_(False),
                )
                .order_by(Lead.created_at, Lead.id)
                .with_for_update()
            ).all()
        )
        people = available_salespeople(db, project)
        if not people:
            left += len(leads)
            continue
        _deal_leads(db, project.id, leads, people, actor_id=actor.id, ip_address=ip_address)
        shared += len(leads)
    db.commit()
    return ShareWaitingResult(shared=shared, left=left)


def set_leave(
    db: Session, actor: User, user_id: uuid.UUID, away_until: date | None, ip_address: str | None
) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    person = db.get(User, user_id)
    if person is None or person.company_id != actor.company_id or not person.is_active or not _works_leads(person):
        raise _validation("user_id", "UNKNOWN_USER", "Choose a salesperson.")
    if away_until is not None and away_until < datetime.now(IST).date():
        raise _validation("away_until", "PAST", "Choose today or a later day.")
    person.away_until = away_until
    record_audit(
        db,
        action="salesperson_leave_set",
        actor_id=actor.id,
        target_type="user",
        target_id=person.id,
        context={"away_until": None if away_until is None else away_until.isoformat()},
        ip_address=ip_address,
    )
    db.commit()
    return get_team_board(db, actor)


def set_late_call_hours(db: Session, actor: User, hours: int | None, ip_address: str | None) -> TeamBoardData:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    company = db.get(Company, actor.company_id)
    if company is None:
        raise _forbidden()
    company.late_call_hours = hours
    record_audit(
        db,
        action="late_call_hours_set",
        actor_id=actor.id,
        target_type="company",
        target_id=company.id,
        context={"hours": hours},
        ip_address=ip_address,
    )
    db.commit()
    return get_team_board(db, actor)


def mark_lead_turn(db: Session, *, project_id: uuid.UUID, user_id: uuid.UUID, at: datetime) -> None:
    db.flush()  # the person may have joined the project a moment ago
    member = db.get(ProjectMember, (project_id, user_id))
    if member is not None:
        member.last_lead_at = at


def in_turn(db: Session, project_id: uuid.UUID, user_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    """The same people, whoever has waited longest for a lead on this project first."""
    last = dict(
        db.execute(
            select(ProjectMember.user_id, ProjectMember.last_lead_at).where(
                ProjectMember.project_id == project_id, ProjectMember.user_id.in_(user_ids)
            )
        ).all()
    )
    never = datetime.min.replace(tzinfo=UTC)
    return sorted(user_ids, key=lambda user_id: last.get(user_id) or never)


def _deal_leads(
    db: Session,
    project_id: uuid.UUID,
    leads: list[Lead],
    receivers: list[uuid.UUID],
    *,
    actor_id: uuid.UUID,
    ip_address: str | None,
) -> None:
    """Share leads starting with whoever is next, and remember who got the last one."""
    now = datetime.now(UTC)
    order = in_turn(db, project_id, receivers)
    share_leads(db, leads, to_owner_ids=order, actor_id=actor_id, now=now, ip_address=ip_address)
    for position in range(max(0, len(leads) - len(order)), len(leads)):
        # A microsecond apart, so the order in which they got them is kept.
        mark_lead_turn(
            db,
            project_id=project_id,
            user_id=order[position % len(order)],
            at=now + timedelta(microseconds=position),
        )


def ensure_project_member(
    db: Session,
    *,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    assigned_by_id: uuid.UUID,
) -> bool:
    """Ensure user is on the project. Returns True when a new membership was created."""
    existing = db.get(ProjectMember, (project_id, user_id))
    if existing is not None:
        return False
    db.add(
        ProjectMember(
            project_id=project_id,
            user_id=user_id,
            assigned_by_id=assigned_by_id,
            created_at=datetime.now(UTC),
        )
    )
    return True


def move_leads(
    db: Session,
    actor: User,
    payload: MoveLeadsRequest,
    ip_address: str | None,
) -> MoveLeadsResult:
    if not manages_team(actor) or actor.company_id is None:
        raise _forbidden()
    receivers = list(dict.fromkeys(payload.to_user_ids))
    if payload.from_user_id in receivers:
        raise _validation("to_user_ids", "SAME_PERSON", "Choose a different salesperson.")
    project = db.get(Project, payload.project_id)
    if project is None or project.company_id != actor.company_id or project.status != ACTIVE:
        raise _validation("project_id", "UNKNOWN_PROJECT", "Choose a project.")
    owner_projects = project_ids_for_member(db, actor.id)
    if owner_projects and project.id not in owner_projects:
        raise _forbidden()

    def _require_salesperson(user_id: uuid.UUID, field: str) -> User:
        user = db.scalars(
            select(User).where(User.id == user_id).options(selectinload(User.user_roles).selectinload(UserRole.role))
        ).first()
        if user is None or not user.is_active or user.company_id != actor.company_id:
            raise _validation(field, "UNKNOWN_USER", "Choose a salesperson.")
        if not _works_leads(user):
            raise _validation(field, "NOT_SALESPERSON", "Choose a salesperson.")
        return user

    _require_salesperson(payload.from_user_id, "from_user_id")
    for user_id in receivers:
        _require_salesperson(user_id, "to_user_ids")

    # Salespeople only see leads on projects they are assigned to. Moving ownership
    # without membership left Demo with "0 leads" even after a successful move.
    joined = [
        user_id
        for user_id in receivers
        if ensure_project_member(db, project_id=project.id, user_id=user_id, assigned_by_id=actor.id)
    ]
    project_assigned = bool(joined)

    # When only some leads move: open ones first, and of those the ones nobody has called yet.
    called = exists().where(LeadCall.lead_id == Lead.id, LeadCall.is_imported.is_(False))
    query = select(Lead).where(
        Lead.project_id == project.id,
        Lead.owner_id == payload.from_user_id,
        Lead.company_id == actor.company_id,
        Lead.is_deleted.is_(False),
    )
    if payload.which == "open":
        query = query.where(not_(closed_lead_condition()))
    query = query.order_by(closed_lead_condition(), called, Lead.created_at.desc(), Lead.id)
    if payload.limit is not None:
        query = query.limit(payload.limit)
    leads = list(db.scalars(query).all())
    db.flush()
    _deal_leads(db, project.id, leads, receivers, actor_id=actor.id, ip_address=ip_address)
    record_audit(
        db,
        action="leads_moved",
        actor_id=actor.id,
        target_type="project",
        target_id=project.id,
        context={
            "from_user_id": str(payload.from_user_id),
            "to_user_ids": [str(user_id) for user_id in receivers],
            "which": payload.which,
            "moved": len(leads),
            "project_assigned": project_assigned,
        },
        ip_address=ip_address,
    )
    db.commit()
    log_event(
        logger,
        "leads_moved",
        actor_id=str(actor.id),
        moved=len(leads),
        project_id=str(project.id),
        project_assigned=project_assigned,
    )
    return MoveLeadsResult(moved=len(leads), project_assigned=project_assigned)
