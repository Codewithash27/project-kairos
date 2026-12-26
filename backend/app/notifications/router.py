"""HTTP routes for messages inside the app."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user
from app.common.responses import ApiResponse, error_responses
from app.core.database import get_db
from app.leads.late_calls import tell_about_late_calls
from app.notifications.schemas import NotificationList
from app.notifications.service import list_notifications, mark_all_read
from app.users.models import User

router = APIRouter()


@router.get(
    "",
    response_model=ApiResponse[NotificationList],
    summary="My notifications",
    description="The newest 30. For someone who runs the team this also looks for new leads nobody has called yet.",
    responses=error_responses(401),
)
def get_notifications(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ApiResponse[NotificationList]:
    tell_about_late_calls(db, user)
    return ApiResponse(data=list_notifications(db, user), message="Success")


@router.post(
    "/read",
    response_model=ApiResponse[NotificationList],
    summary="Mark all my notifications as read",
    responses=error_responses(401),
)
def post_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> ApiResponse[NotificationList]:
    mark_all_read(db, user)
    return ApiResponse(data=list_notifications(db, user), message="Success")
