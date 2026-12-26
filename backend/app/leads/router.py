"""Lead HTTP routes."""

import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.auth.dependencies import client_ip, require_permission
from app.common.responses import ApiResponse, error_responses
from app.core.database import get_db
from app.leads.history import user_names
from app.leads.import_service import check_import_file, import_leads_from_file, parse_choices, preview_import
from app.leads.models import Lead
from app.leads.schemas import (
    CreateLeadCallRequest,
    CreateLeadRequest,
    ImportCheck,
    ImportLeadsResult,
    ImportPreview,
    LeadActivityList,
    LeadAssigneeList,
    LeadCallList,
    LeadCallPublic,
    LeadDueCounts,
    LeadListData,
    LeadPlanStep,
    LeadPriority,
    LeadPublic,
    LeadStatusCounts,
    UpdateLeadRequest,
    to_lead_public,
)
from app.leads.service import (
    LeadFilters,
    create_lead,
    create_lead_call,
    delete_lead,
    get_lead,
    lead_due_counts,
    lead_status_counts,
    list_assignees,
    list_lead_activity,
    list_lead_calls,
    list_leads,
    project_names_for_leads,
    restore_lead,
    update_lead,
)
from app.users.models import User

router = APIRouter()


def _public(db: Session, leads: list[Lead]) -> list[LeadPublic]:
    projects = project_names_for_leads(db, leads)
    owners = user_names(db, {lead.owner_id for lead in leads})
    return [
        to_lead_public(
            lead, None if lead.project_id is None else projects.get(lead.project_id), owners.get(lead.owner_id)
        )
        for lead in leads
    ]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[LeadPublic],
    summary="Create a lead",
    description=(
        "Creates a lead in the caller's company. The owner defaults to the caller. "
        "Assigning a different owner requires leads.assign. A platform administrator must send company_id "
        "when their own account has no company. A mobile number that another lead of the business already has "
        "returns 409 DUPLICATE_LEAD; send allow_duplicate to save it anyway."
    ),
    responses=error_responses(401, 403, 409, 422),
)
def post_lead(
    payload: CreateLeadRequest,
    request: Request,
    actor: User = Depends(require_permission("leads.create")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadPublic]:
    created = create_lead(db, actor=actor, payload=payload, ip_address=client_ip(request))
    return ApiResponse(data=_public(db, [created])[0], message="Lead created.")


@router.get(
    "",
    response_model=ApiResponse[LeadListData],
    summary="List leads",
    description=(
        "Returns leads visible to the caller. A salesperson sees leads they own. "
        "A business owner sees every lead in their company. A super admin sees every company. "
        "Dates are Indian calendar days. due picks open leads that are late, due today, upcoming or without a date. "
        "sort=followup puts the earliest follow-up first. deleted lists removed leads and needs leads.delete. "
        "waiting lists open leads that no salesperson of their project has yet. "
        "Results are paginated."
    ),
    responses=error_responses(401, 403, 422),
)
def get_leads(
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
    search: str | None = Query(default=None, max_length=100),
    status_filter: str | None = Query(default=None, alias="status", max_length=40),
    owner_id: uuid.UUID | None = Query(default=None),
    source: str | None = Query(default=None, max_length=80),
    priority: LeadPriority | None = Query(default=None),
    next_followup_at: date | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    plan_step: LeadPlanStep | None = Query(default=None),
    exclude_lost: bool = Query(default=False),
    has_followup: bool = Query(default=False),
    due: Literal["late", "today", "upcoming", "none"] | None = Query(default=None),
    followup_from: date | None = Query(default=None),
    followup_to: date | None = Query(default=None),
    sort: Literal["newest", "followup", "updated", "priority", "name"] = Query(default="newest"),
    deleted: bool = Query(default=False),
    waiting: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> ApiResponse[LeadListData]:
    leads, total = list_leads(
        db,
        actor=actor,
        filters=LeadFilters(
            search=search,
            status=status_filter,
            owner_id=owner_id,
            source=source,
            priority=priority,
            next_followup_on=next_followup_at,
            project_id=project_id,
            plan_step=plan_step,
            exclude_lost=exclude_lost,
            has_followup=has_followup,
            due=due,
            followup_from=followup_from,
            followup_to=followup_to,
            sort=sort,
            deleted=deleted,
            waiting=waiting,
        ),
        limit=limit,
        offset=offset,
    )
    return ApiResponse(
        data=LeadListData(items=_public(db, leads), total=total),
        message="Success",
    )


@router.get(
    "/due-counts",
    response_model=ApiResponse[LeadDueCounts],
    summary="Count reminders",
    description="Open leads that are late, due today and upcoming, inside the caller's scope.",
    responses=error_responses(401, 403),
)
def get_due_counts(
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
    project_id: uuid.UUID | None = Query(default=None),
    followup_from: date | None = Query(default=None),
    followup_to: date | None = Query(default=None),
) -> ApiResponse[LeadDueCounts]:
    counts = lead_due_counts(
        db, actor=actor, project_id=project_id, followup_from=followup_from, followup_to=followup_to
    )
    return ApiResponse(data=counts, message="Success")


@router.get(
    "/status-counts",
    response_model=ApiResponse[LeadStatusCounts],
    summary="Count leads by status",
    description="Leads in every status, inside the caller's scope.",
    responses=error_responses(401, 403),
)
def get_status_counts(
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
    project_id: uuid.UUID | None = Query(default=None),
) -> ApiResponse[LeadStatusCounts]:
    return ApiResponse(data=lead_status_counts(db, actor=actor, project_id=project_id), message="Success")


@router.get(
    "/assignees",
    response_model=ApiResponse[LeadAssigneeList],
    summary="People a lead can be given to",
    description="Active salespeople of the business. A platform administrator sends company_id.",
    responses=error_responses(401, 403),
)
def get_assignees(
    actor: User = Depends(require_permission("leads.assign")),
    db: Session = Depends(get_db),
    company_id: uuid.UUID | None = Query(default=None),
) -> ApiResponse[LeadAssigneeList]:
    return ApiResponse(data=list_assignees(db, actor=actor, company_id=company_id), message="Success")


@router.post(
    "/import/check",
    response_model=ApiResponse[ImportCheck],
    summary="Look at a file before importing it",
    description="Saves nothing. Says which columns are known and suggests something for the others.",
    responses=error_responses(401, 403, 422),
)
def post_check_import(
    project_id: uuid.UUID = Form(...),
    file: UploadFile = File(...),
    actor: User = Depends(require_permission("leads.create")),
    db: Session = Depends(get_db),
) -> ApiResponse[ImportCheck]:
    found = check_import_file(
        db, actor=actor, project_id=project_id, file_bytes=file.file.read(), filename=file.filename or "leads.xlsx"
    )
    return ApiResponse(data=found, message="Success")


@router.post(
    "/import/preview",
    response_model=ApiResponse[ImportPreview],
    summary="See what an import would do",
    description="Takes the same form as the import and saves nothing.",
    responses=error_responses(401, 403, 409, 422),
)
def post_preview_import(
    project_id: uuid.UUID = Form(...),
    file: UploadFile = File(...),
    owner_ids: list[uuid.UUID] | None = Form(default=None),
    share_in_turn: bool = Form(default=False),
    columns: str | None = Form(default=None, max_length=50_000),
    actor: User = Depends(require_permission("leads.create")),
    db: Session = Depends(get_db),
) -> ApiResponse[ImportPreview]:
    found = preview_import(
        db,
        actor=actor,
        project_id=project_id,
        file_bytes=file.file.read(),
        filename=file.filename or "leads.xlsx",
        owner_ids=owner_ids or [],
        share_in_turn=share_in_turn,
        choices=parse_choices(columns),
    )
    return ApiResponse(data=found, message="Success")


@router.post(
    "/import",
    response_model=ApiResponse[ImportLeadsResult],
    summary="Import leads from Excel or CSV",
    description=(
        "Uploads an .xlsx or .csv file and creates leads for the given project. "
        "Columns are matched by header name to common lead fields and the project's Lead Fields. "
        "Repeated call-summary / follow-up columns are merged into Follow-up notes when that field exists. "
        "Columns with data that match nothing stop the import with UNKNOWN_COLUMNS, unless `columns` "
        "(JSON, one ImportColumnChoice each) says what to do: add a new field, put it into a field, or leave it out. "
        "Rows with a mobile that already exists in the company are skipped; when their enquiry date is newer, "
        "the existing lead gets an 'enquired again' note and a follow-up for today. "
        "Leads belong to the caller, or are shared between owner_ids or, with share_in_turn, between everyone "
        "on the project who is not on leave, longest wait first (needs leads.assign)."
    ),
    responses=error_responses(401, 403, 409, 422),
)
def post_import_leads(
    request: Request,
    project_id: uuid.UUID = Form(...),
    file: UploadFile = File(...),
    owner_ids: list[uuid.UUID] | None = Form(default=None),
    share_in_turn: bool = Form(default=False),
    columns: str | None = Form(default=None, max_length=50_000),
    actor: User = Depends(require_permission("leads.create")),
    db: Session = Depends(get_db),
) -> ApiResponse[ImportLeadsResult]:
    # A plain function runs in a worker thread, so a long import does not stop everyone else.
    raw = file.file.read()
    result = import_leads_from_file(
        db,
        actor=actor,
        project_id=project_id,
        file_bytes=raw,
        filename=file.filename or "leads.xlsx",
        owner_ids=owner_ids or [],
        share_in_turn=share_in_turn,
        choices=parse_choices(columns),
        ip_address=client_ip(request),
    )
    message = f"Imported {result.created} lead(s)."
    if result.skipped:
        message = f"Imported {result.created} lead(s); skipped {result.skipped}."
    if result.repeat_enquiries:
        message += f" {len(result.repeat_enquiries)} customer(s) asked again."
    return ApiResponse(data=result, message=message)


@router.get(
    "/{lead_id}/activity",
    response_model=ApiResponse[LeadActivityList],
    summary="Lead activity",
    description="Returns recent activity for one lead from the audit log.",
    responses=error_responses(401, 403, 404),
)
def get_lead_activity(
    lead_id: uuid.UUID,
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=100),
) -> ApiResponse[LeadActivityList]:
    return ApiResponse(
        data=list_lead_activity(db, actor=actor, lead_id=lead_id, limit=limit),
        message="Success",
    )


@router.get(
    "/{lead_id}/calls",
    response_model=ApiResponse[LeadCallList],
    summary="List calls for a lead",
    description="Returns every logged call for one lead, newest first. Each row keeps its own summary.",
    responses=error_responses(401, 403, 404),
)
def get_lead_calls(
    lead_id: uuid.UUID,
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadCallList]:
    return ApiResponse(data=list_lead_calls(db, actor=actor, lead_id=lead_id), message="Success")


@router.post(
    "/{lead_id}/calls",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[LeadCallPublic],
    summary="Log a call",
    description=(
        "Stores one call on the lead. Connected requires a summary. "
        "The summary of a connected call also becomes the lead's latest call summary. Older calls stay on this list. "
        "The next follow-up, plan step, stage and order amount can be saved in the same request."
    ),
    responses=error_responses(401, 403, 404, 422),
)
def post_lead_call(
    lead_id: uuid.UUID,
    payload: CreateLeadCallRequest,
    request: Request,
    actor: User = Depends(require_permission("leads.update")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadCallPublic]:
    created = create_lead_call(
        db,
        actor=actor,
        lead_id=lead_id,
        payload=payload,
        ip_address=client_ip(request),
    )
    label = "Connected" if created.outcome == "connected" else "No answer"
    return ApiResponse(data=created, message=f"{label} saved.")


@router.get(
    "/{lead_id}",
    response_model=ApiResponse[LeadPublic],
    summary="Read a lead",
    description="Returns one lead when it is inside the caller's company and ownership scope.",
    responses=error_responses(401, 403, 404),
)
def get_one_lead(
    lead_id: uuid.UUID,
    actor: User = Depends(require_permission("leads.read")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadPublic]:
    lead = get_lead(db, actor=actor, lead_id=lead_id)
    return ApiResponse(data=_public(db, [lead])[0], message="Success")


@router.patch(
    "/{lead_id}",
    response_model=ApiResponse[LeadPublic],
    summary="Update a lead",
    description=(
        "Updates a lead inside the caller's scope. Changing owner_id assigns the lead and requires "
        "leads.assign. Salespeople cannot assign a lead to someone else."
    ),
    responses=error_responses(401, 403, 404, 422),
)
def patch_lead(
    lead_id: uuid.UUID,
    payload: UpdateLeadRequest,
    request: Request,
    actor: User = Depends(require_permission("leads.update")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadPublic]:
    updated = update_lead(
        db,
        actor=actor,
        lead_id=lead_id,
        payload=payload,
        ip_address=client_ip(request),
    )
    return ApiResponse(data=_public(db, [updated])[0], message="Lead updated.")


@router.delete(
    "/{lead_id}",
    response_model=ApiResponse[LeadPublic],
    summary="Delete a lead",
    description="Soft-deletes a lead inside the caller's scope by setting is_deleted. The row is kept.",
    responses=error_responses(401, 403, 404),
)
def remove_lead(
    lead_id: uuid.UUID,
    request: Request,
    actor: User = Depends(require_permission("leads.delete")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadPublic]:
    deleted = delete_lead(db, actor=actor, lead_id=lead_id, ip_address=client_ip(request))
    return ApiResponse(data=_public(db, [deleted])[0], message="Lead deleted.")


@router.post(
    "/{lead_id}/restore",
    response_model=ApiResponse[LeadPublic],
    summary="Restore a deleted lead",
    description="Brings back a deleted lead. Needs leads.delete, like deleting it.",
    responses=error_responses(401, 403, 404, 409),
)
def post_restore_lead(
    lead_id: uuid.UUID,
    request: Request,
    allow_duplicate: bool = Query(default=False),
    actor: User = Depends(require_permission("leads.delete")),
    db: Session = Depends(get_db),
) -> ApiResponse[LeadPublic]:
    restored = restore_lead(
        db, actor=actor, lead_id=lead_id, allow_duplicate=allow_duplicate, ip_address=client_ip(request)
    )
    return ApiResponse(data=_public(db, [restored])[0], message="Lead restored.")
