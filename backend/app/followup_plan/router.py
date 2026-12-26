"""Follow-up plan HTTP routes. One plan per business, the same for everyone in it."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.access.rbac import has_permission, is_platform_admin
from app.audit.service import record_audit
from app.auth.dependencies import client_ip, require_permission
from app.common.exceptions import AppError, ErrorCode
from app.common.responses import ApiResponse, error_responses
from app.core.database import get_db
from app.followup_plan.schemas import DEFAULT_PLAN, FollowupPlanData, FollowupStep, SaveFollowupPlanRequest
from app.organization.models import Company
from app.users.models import User

router = APIRouter()
EDIT_PERMISSION = "team.manage"


def _company(db: Session, actor: User, company_id: uuid.UUID | None) -> Company | None:
    """The caller's own business. The platform admin says which one."""
    wanted = company_id if is_platform_admin(actor) else actor.company_id
    if not is_platform_admin(actor) and company_id not in (None, actor.company_id):
        raise AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.", 403)
    return None if wanted is None else db.get(Company, wanted)


def _data(company: Company | None, actor: User) -> FollowupPlanData:
    saved = None if company is None else company.followup_plan
    steps = (
        [FollowupStep(**step) for step in saved]
        if saved
        else [FollowupStep(label=label, gap_days=days) for label, days in DEFAULT_PLAN]
    )
    return FollowupPlanData(
        steps=steps,
        is_default=not saved,
        can_edit=company is not None and has_permission(actor, EDIT_PERMISSION),
    )


@router.get(
    "",
    response_model=ApiResponse[FollowupPlanData],
    summary="Read the follow-up plan",
    description="The follow-up steps of the caller's business, or the standard plan when none is saved.",
    responses=error_responses(401, 403),
)
def get_followup_plan(
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
    company_id: uuid.UUID | None = Query(default=None),
) -> ApiResponse[FollowupPlanData]:
    return ApiResponse(data=_data(_company(db, actor, company_id), actor), message="Success")


@router.put(
    "",
    response_model=ApiResponse[FollowupPlanData],
    summary="Save the follow-up plan",
    description="Changes the plan for everyone in the business. Leads keep the step they are on.",
    responses=error_responses(401, 403, 422),
)
def put_followup_plan(
    payload: SaveFollowupPlanRequest,
    request: Request,
    actor: User = Depends(require_permission(EDIT_PERMISSION)),
    db: Session = Depends(get_db),
    company_id: uuid.UUID | None = Query(default=None),
) -> ApiResponse[FollowupPlanData]:
    company = _company(db, actor, company_id)
    if company is None:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Choose a business.", 422)
    company.followup_plan = [step.model_dump() for step in payload.steps]
    company.updated_at = datetime.now(UTC)
    record_audit(
        db,
        action="followup_plan_updated",
        actor_id=actor.id,
        target_type="company",
        target_id=company.id,
        context={"steps": [step.label for step in payload.steps]},
        ip_address=client_ip(request),
    )
    db.commit()
    return ApiResponse(data=_data(company, actor), message="Follow-up plan saved.")
