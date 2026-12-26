"""The website form of a project."""

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.common.mobile import normalize_lead_mobile


class PublicForm(BaseModel):
    project_name: str
    company_name: str
    token: str


class PublicEnquiry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=2, max_length=120)
    mobile: str = Field(min_length=1, max_length=20)
    email: EmailStr | None = Field(default=None, max_length=150)
    requirement: str | None = Field(default=None, max_length=1000)
    token: str = Field(max_length=200)
    # People do not see this box. Only programs fill it.
    website: str = Field(default="", max_length=500)

    @field_validator("full_name", "requirement")
    @classmethod
    def collapse(cls, value: str | None) -> str | None:
        return None if value is None else " ".join(value.split()) or None

    @field_validator("full_name")
    @classmethod
    def real_name(cls, value: str | None) -> str:
        if value is None or len(value) < 2 or "://" in value or "www." in value.lower():
            raise ValueError("Enter your name.")
        return value

    @field_validator("email", mode="before")
    @classmethod
    def blank_email(cls, value: object) -> object:
        return (value.strip().lower() or None) if isinstance(value, str) else value

    @field_validator("mobile")
    @classmethod
    def clean_mobile(cls, value: str) -> str:
        cleaned = normalize_lead_mobile(value)
        if cleaned is None:
            raise ValueError("Mobile number must be 10 or 12 digits.")
        return cleaned


class ProjectForm(BaseModel):
    is_on: bool
    key: str | None


class SetProjectForm(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_on: bool
    # A new link. The old one stops working, for a form that gets spam.
    new_link: bool = False
