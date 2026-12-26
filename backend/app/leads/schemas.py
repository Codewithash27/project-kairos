"""Lead request and response schemas."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.auth.schemas import normalize_email
from app.common.mobile import normalize_lead_mobile
from app.lead_fields.schemas import FieldType
from app.leads.models import Lead

LeadStatus = str
LeadPriority = Literal["low", "medium", "high"]
LeadPlanStep = str

# Demo seed rows used title-case labels; API always returns canonical values.
_PRIORITY_PUBLIC = {
    "low": "low",
    "medium": "medium",
    "high": "high",
    "Cold": "low",
    "Warm": "medium",
    "Hot": "high",
}
_STATUS_PUBLIC = {
    "new": "new",
    "contacted": "contacted",
    "qualified": "qualified",
    "unqualified": "lost",
    "lost": "lost",
    "New": "new",
    "Contacted": "contacted",
    "In Progress": "in_progress",
    "in_progress": "in_progress",
    "Qualified": "qualified",
    "Won": "won",
    "won": "won",
    "Lost": "lost",
    "Nurture": "nurture",
    "nurture": "nurture",
}


def normalize_priority(value: str) -> str:
    return _PRIORITY_PUBLIC.get(value, "medium")


def normalize_status(value: str) -> str:
    mapped = _STATUS_PUBLIC.get(value)
    if mapped is not None:
        return mapped
    cleaned = value.strip().lower().replace(" ", "_")
    return cleaned[:40] or "new"


def _collapse(value: str) -> str:
    return " ".join(value.split())


def _optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class CreateLeadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=1, max_length=120)
    mobile: str = Field(min_length=1, max_length=20)
    alternate_mobile: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = Field(default=None, max_length=150)
    company_name: str | None = Field(default=None, max_length=150)
    city: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=4000)
    requirement: str | None = Field(default=None, max_length=4000)
    expected_value: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=2)
    order_amount: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=2)
    enquiry_date: date | None = None
    reference_name: str | None = Field(default=None, max_length=120)
    call_summary: str | None = Field(default=None, max_length=4000)
    lead_source: str | None = Field(default=None, max_length=80)
    owner_id: uuid.UUID | None = None
    company_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    status: str | None = Field(default=None, max_length=40)
    priority: LeadPriority = "medium"
    plan_step: LeadPlanStep = Field(default="Day 1", min_length=1, max_length=40)
    # Optional: a new lead can be saved without a reminder (it then shows under Reminders → New leads).
    next_followup_at: datetime | None = None
    extra_values: dict[str, Any] | None = None
    # Save even though another lead of this business has the same mobile number.
    allow_duplicate: bool = False
    # Without an owner: give it to the salesperson of the project who has waited longest.
    share_in_turn: bool = False

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = _collapse(value)
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("email", mode="before")
    @classmethod
    def blank_email(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = normalize_email(value)
            return cleaned or None
        return value

    @field_validator("company_name", "city", "lead_source", "reference_name")
    @classmethod
    def clean_short_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _optional_text(_collapse(value))

    @field_validator("address", "requirement", "alternate_mobile", "call_summary")
    @classmethod
    def clean_free_text(cls, value: str | None) -> str | None:
        return _optional_text(value)

    @field_validator("mobile")
    @classmethod
    def clean_mobile(cls, value: str) -> str:
        cleaned = normalize_lead_mobile(value)
        if cleaned is None:
            raise ValueError("Mobile number must be 10 or 12 digits.")
        return cleaned


class UpdateLeadRequest(BaseModel):
    """Omitted fields stay unchanged. Null clears an optional text field."""

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=120)
    mobile: str | None = Field(default=None, max_length=20)
    alternate_mobile: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = Field(default=None, max_length=150)
    company_name: str | None = Field(default=None, max_length=150)
    city: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=4000)
    requirement: str | None = Field(default=None, max_length=4000)
    expected_value: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=2)
    order_amount: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=2)
    enquiry_date: date | None = None
    reference_name: str | None = Field(default=None, max_length=120)
    call_summary: str | None = Field(default=None, max_length=4000)
    lead_source: str | None = Field(default=None, max_length=80)
    owner_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    status: str | None = Field(default=None, max_length=40)
    priority: LeadPriority | None = None
    plan_step: LeadPlanStep | None = Field(default=None, min_length=1, max_length=40)
    next_followup_at: datetime | None = None
    extra_values: dict[str, Any] | None = None
    allow_duplicate: bool = False

    @field_validator("mobile")
    @classmethod
    def clean_mobile(cls, value: str | None) -> str | None:
        return normalize_lead_mobile(value)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = _collapse(value)
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("email", mode="before")
    @classmethod
    def blank_email(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = normalize_email(value)
            return cleaned or None
        return value

    @field_validator("company_name", "city", "lead_source", "reference_name")
    @classmethod
    def clean_short_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _optional_text(_collapse(value))

    @field_validator("address", "requirement", "alternate_mobile", "call_summary")
    @classmethod
    def clean_free_text(cls, value: str | None) -> str | None:
        return _optional_text(value)


class LeadPublic(BaseModel):
    id: str
    company_id: str
    project_id: str | None
    project_name: str | None
    lead_number: str
    full_name: str
    mobile: str
    alternate_mobile: str | None
    email: str | None
    company_name: str | None
    city: str | None
    address: str | None
    requirement: str | None
    expected_value: str | None
    order_amount: str | None
    won_at: datetime | None
    won_by_id: str | None
    enquiry_date: date | None
    reference_name: str | None
    call_summary: str | None
    lead_source: str | None
    owner_id: str
    owner_name: str | None
    created_by_id: str
    status: str
    priority: str
    plan_step: str
    next_followup_at: datetime | None
    extra_values: dict[str, Any]
    is_deleted: bool
    created_at: datetime
    updated_at: datetime


class LeadListData(BaseModel):
    items: list[LeadPublic]
    total: int


class ImportLeadError(BaseModel):
    row: int
    message: str
    name: str | None = None
    mobile: str | None = None


class ImportFieldTarget(BaseModel):
    """A place on the lead that no column of the file fills yet."""

    key: str
    label: str
    is_required: bool


class ImportSuggestion(BaseModel):
    action: Literal["new", "use", "skip"]
    target: str | None
    label: str | None
    field_type: FieldType


class ImportColumn(BaseModel):
    """A column nobody knows, with what it holds."""

    index: int
    name: str
    samples: list[str]
    filled: int
    field_types: list[FieldType]
    suggestion: ImportSuggestion


class ImportCheck(BaseModel):
    rows: int
    is_cut: bool
    matched: list[str]
    columns: list[ImportColumn]
    targets: list[ImportFieldTarget]
    can_add_fields: bool


class ImportColumnChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")

    index: int = Field(ge=0)
    action: Literal["new", "use", "skip"]
    target: str | None = Field(default=None, max_length=60)
    label: str | None = Field(default=None, max_length=60)
    field_type: FieldType = "text"

    @model_validator(mode="after")
    def use_needs_target(self) -> "ImportColumnChoice":
        if self.action == "use" and not self.target:
            raise ValueError("Choose where the column goes.")
        return self


class ImportPreviewRow(BaseModel):
    row: int
    result: Literal["new", "repeat", "left_out"]
    # Why it is left out, or which lead it belongs to.
    note: str
    owner_name: str
    # One text per column.
    cells: list[str]


class ImportPreviewColumn(BaseModel):
    label: str
    file_name: str
    is_new: bool


class ImportPreview(BaseModel):
    """What an import would do. Nothing is saved."""

    created: int
    skipped: int
    repeated: int
    columns: list[ImportPreviewColumn]
    rows: list[ImportPreviewRow]
    ignored_columns: list[str]


class ImportRepeatEnquiry(BaseModel):
    """A customer who is already a lead and has asked again."""

    row: int
    lead_number: str
    owner_name: str
    is_closed: bool


class ImportLeadsResult(BaseModel):
    created: int
    skipped: int
    errors: list[ImportLeadError]
    repeat_enquiries: list[ImportRepeatEnquiry]
    ignored_columns: list[str]
    headers_seen: list[str]


class LeadDueCounts(BaseModel):
    late: int
    today: int
    upcoming: int


class LeadStatusCounts(BaseModel):
    total: int
    by_status: dict[str, int]
    # Open leads no salesperson has yet. Zero for people who may not give leads.
    waiting: int = 0


class LeadAssignee(BaseModel):
    id: str
    full_name: str
    is_away: bool = False


class LeadAssigneeList(BaseModel):
    items: list[LeadAssignee]


class LeadActivityItem(BaseModel):
    id: str
    action: str
    actor_name: str
    at: datetime
    message: str


class LeadActivityList(BaseModel):
    items: list[LeadActivityItem]


LeadCallOutcome = Literal["connected", "no_answer"]


class CreateLeadCallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outcome: LeadCallOutcome
    summary: str | None = Field(default=None, max_length=4000)
    # Saved together with the call, or not at all. Leave out what should stay unchanged.
    next_followup_at: datetime | None = None
    plan_step: LeadPlanStep | None = Field(default=None, min_length=1, max_length=40)
    status: str | None = Field(default=None, max_length=40)
    order_amount: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=2)

    @field_validator("summary")
    @classmethod
    def clean_summary(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class LeadCallPublic(BaseModel):
    id: str
    lead_id: str
    user_id: str | None
    user_name: str
    outcome: str
    summary: str | None
    is_imported: bool
    created_at: datetime


class LeadCallList(BaseModel):
    items: list[LeadCallPublic]


def to_lead_public(lead: Lead, project_name: str | None = None, owner_name: str | None = None) -> LeadPublic:
    expected = None if lead.expected_value is None else f"{lead.expected_value:.2f}"
    extras = lead.extra_values if isinstance(lead.extra_values, dict) else {}
    return LeadPublic(
        id=str(lead.id),
        company_id=str(lead.company_id),
        project_id=None if lead.project_id is None else str(lead.project_id),
        project_name=project_name,
        lead_number=lead.lead_number,
        full_name=lead.full_name,
        mobile=lead.mobile,
        alternate_mobile=lead.alternate_mobile,
        email=lead.email,
        company_name=lead.company_name,
        city=lead.city,
        address=lead.address,
        requirement=lead.requirement,
        expected_value=expected,
        order_amount=None if lead.order_amount is None else f"{lead.order_amount:.2f}",
        won_at=lead.won_at,
        won_by_id=None if lead.won_by_id is None else str(lead.won_by_id),
        enquiry_date=lead.enquiry_date,
        reference_name=lead.reference_name,
        call_summary=lead.call_summary,
        lead_source=lead.lead_source,
        owner_id=str(lead.owner_id),
        owner_name=owner_name,
        created_by_id=str(lead.created_by_id),
        status=normalize_status(lead.status),
        priority=normalize_priority(lead.priority),
        plan_step=(lead.plan_step or "Day 1").strip()[:40] or "Day 1",
        next_followup_at=lead.next_followup_at,
        extra_values=extras,
        is_deleted=lead.is_deleted,
        created_at=lead.created_at,
        updated_at=lead.updated_at,
    )
