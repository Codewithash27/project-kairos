"""HTTP routes for website forms. The first two are open to everyone and use no cookies."""

import uuid

from fastapi import APIRouter, Depends, Path, Request
from sqlalchemy.orm import Session

from app.auth.dependencies import client_ip, get_current_user
from app.common.responses import ApiResponse, error_responses
from app.core.database import get_db
from app.public_forms.schemas import ProjectForm, PublicEnquiry, PublicForm, SetProjectForm
from app.public_forms.service import get_project_form, open_form, save_enquiry, set_project_form
from app.users.models import User

public_router = APIRouter()
router = APIRouter()

FormKey = Path(min_length=10, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")


@public_router.get(
    "/{key}",
    response_model=ApiResponse[PublicForm],
    summary="Open a website form",
    responses=error_responses(404),
)
def get_public_form(key: str = FormKey, db: Session = Depends(get_db)) -> ApiResponse[PublicForm]:
    return ApiResponse(data=open_form(db, key), message="Success")


@public_router.post(
    "/{key}",
    response_model=ApiResponse[None],
    summary="Send a website form",
    description="Creates a lead and gives it to the next salesperson. A known customer asks again instead.",
    responses=error_responses(400, 404, 422, 429),
)
def post_public_form(
    payload: PublicEnquiry, request: Request, key: str = FormKey, db: Session = Depends(get_db)
) -> ApiResponse[None]:
    save_enquiry(db, key, payload, client_ip(request))
    return ApiResponse(data=None, message="Thank you. We will call you soon.")


@router.get(
    "/{project_id}/form",
    response_model=ApiResponse[ProjectForm],
    summary="Website form of a project",
    responses=error_responses(401, 403, 404),
)
def get_form(
    project_id: uuid.UUID, actor: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ApiResponse[ProjectForm]:
    return ApiResponse(data=get_project_form(db, actor, project_id), message="Success")


@router.put(
    "/{project_id}/form",
    response_model=ApiResponse[ProjectForm],
    summary="Turn the website form on or off, or give it a new link",
    responses=error_responses(401, 403, 404, 422),
)
def put_form(
    project_id: uuid.UUID,
    payload: SetProjectForm,
    request: Request,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ApiResponse[ProjectForm]:
    return ApiResponse(data=set_project_form(db, actor, project_id, payload, client_ip(request)), message="Saved.")
