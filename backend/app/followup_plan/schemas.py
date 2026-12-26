"""Follow-up plan request and response schemas."""

from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# The same first plan the app always had: after Day 1 wait 2 days, then Day 3, and so on.
DEFAULT_PLAN: tuple[tuple[str, int], ...] = (
    ("Day 1", 2),
    ("Day 3", 4),
    ("Day 7", 14),
    ("Day 21", 69),
    ("3-month review", 90),
)
CUSTOM_STEP = "custom"


class FollowupStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=40)
    gap_days: int = Field(ge=1, le=365, description="Days to wait after this step before the next one.")

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Give every step a name.")
        if cleaned.lower() == CUSTOM_STEP:
            raise ValueError("Custom is already used for one-off dates. Choose another name.")
        return cleaned


class SaveFollowupPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    steps: list[FollowupStep] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def unique_names(self) -> Self:
        names = [step.label.lower() for step in self.steps]
        if len(names) != len(set(names)):
            raise ValueError("Every step needs a different name.")
        return self


class FollowupPlanData(BaseModel):
    steps: list[FollowupStep]
    is_default: bool
    can_edit: bool
