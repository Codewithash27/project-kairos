"""Read Excel and CSV files and create leads for a project."""

from __future__ import annotations

import dataclasses
import json
import logging
import re
import uuid
from collections import Counter
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access.rbac import has_permission, users_with_permission
from app.common.exceptions import AppError, ErrorCode
from app.common.mobile import normalize_lead_mobile
from app.lead_fields.models import OPTION_TYPES, LeadField
from app.lead_fields.schemas import CreateLeadFieldRequest
from app.lead_fields.service import accessible_project, active_fields_for_project, create_field
from app.leads.history import user_names
from app.leads.import_columns import (
    NOTES,
    TARGET_LABELS,
    ColumnPlan,
    column_letter,
    column_values,
    distinct_values,
    free_targets,
    notes_field_key,
    plan_columns,
    suggest_columns,
)
from app.leads.import_files import (
    MAX_ROWS,
    cell_phone,
    cell_text,
    file_error,
    parse_datetime,
    parse_decimal,
    read_rows,
    shortened_number,
    shown_cell,
)
from app.leads.models import Lead
from app.leads.outcome import IST
from app.leads.schemas import (
    CreateLeadRequest,
    ImportCheck,
    ImportColumnChoice,
    ImportFieldTarget,
    ImportLeadError,
    ImportLeadsResult,
    ImportPreview,
    ImportPreviewColumn,
    ImportPreviewRow,
    ImportRepeatEnquiry,
    LeadPriority,
    normalize_priority,
    normalize_status,
)
from app.leads.service import ASSIGN_PERMISSION, create_lead, record_repeat_enquiry
from app.notifications.service import NEW_LEAD, notify
from app.organization.models import Project
from app.permissions.service import get_permission_keys
from app.pipeline.service import assert_stage_key, entry_stage_key, is_closed_stage
from app.team.service import available_salespeople, in_turn
from app.users.models import User

logger = logging.getLogger("app.leads.import")

_PRIORITY_LABELS = {"high": "Hot", "medium": "Warm", "low": "Cold"}


@dataclasses.dataclass
class ImportRun:
    result: ImportLeadsResult
    # The new leads, each with its row in the file.
    saved: list[tuple[int, Lead]]
    # All of them. The result carries only the first ones.
    errors: list[ImportLeadError]
    plan: ColumnPlan
    rows: list[tuple[int, tuple[object, ...]]]


_STATUS_ALIASES = {
    "followup": "in_progress",
    "follow-up": "in_progress",
    "follow up": "in_progress",
    "converted": "won",
    "closed": "won",
    "connected": "contacted",
    "not connected": "contacted",
    "lost": "lost",
    "new": "new",
    "hot": "new",
    "warm": "contacted",
    "cold": "nurture",
}

_PRIORITY_ALIASES = {
    "hot": "high",
    "warm": "medium",
    "cold": "low",
    "high": "high",
    "medium": "medium",
    "low": "low",
}


def _map_priority(raw: object) -> LeadPriority:
    text = (cell_text(raw) or "").strip().lower()
    mapped = _PRIORITY_ALIASES.get(text)
    if mapped in ("low", "medium", "high"):
        return mapped  # type: ignore[return-value]
    return normalize_priority(text or "medium")  # type: ignore[return-value]


def _map_status_raw(raw: object) -> str | None:
    text = (cell_text(raw) or "").strip().lower()
    if not text:
        return None
    if text in _STATUS_ALIASES:
        return _STATUS_ALIASES[text]
    return normalize_status(text)


def _followup_time(value: datetime | None) -> datetime:
    """A date without a time means that morning. No date at all means tomorrow morning."""
    if value is None:
        value = (datetime.now(IST) + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    if value.hour == 0 and value.minute == 0:
        return value.replace(hour=10, minute=30)
    return value


def _known_leads(db: Session, company_id: uuid.UUID) -> dict[str, uuid.UUID]:
    """Mobile number -> the newest live lead of the business that has it."""
    rows = db.execute(
        select(Lead.mobile, Lead.id)
        .where(Lead.company_id == company_id, Lead.is_deleted.is_(False))
        .order_by(Lead.created_at)
    ).all()
    known: dict[str, uuid.UUID] = {}
    for mobile, lead_id in rows:
        try:
            known[normalize_lead_mobile(mobile) or mobile] = lead_id
        except ValueError:
            known[mobile] = lead_id
    return known


def _import_owners(db: Session, actor: User, company_id: uuid.UUID, owner_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    """The people who share the new leads, one each in turn. Empty means the person uploading."""
    chosen = list(dict.fromkeys(owner_ids))
    if not chosen or chosen == [actor.id]:
        return []
    if ASSIGN_PERMISSION not in get_permission_keys(db, actor.id):
        raise AppError(ErrorCode.FORBIDDEN, "You cannot assign leads to other users.", 403)
    allowed = {user.id for user in users_with_permission(db, "leads.work", company_id)} | {actor.id}
    if not set(chosen) <= allowed:
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            "Choose salespeople from this business.",
            422,
            details=[
                {"field": "owner_ids", "code": "UNKNOWN_OWNER", "message": "Choose salespeople from this business."}
            ],
        )
    return chosen


def _match_options(definition: LeadField, text: str) -> str | list[str]:
    """Same option, other capital letters. Several options of a multi-select stand in one cell."""
    options = {str(option).casefold(): str(option) for option in definition.options or []}
    if definition.field_type == "multi" and text.casefold() not in options:
        parts = [part.strip() for part in re.split(r"[,;|]", text) if part.strip()]
        return [options.get(part.casefold(), part) for part in parts]
    return options.get(text.casefold(), text)


def parse_choices(raw: str | None) -> list[ImportColumnChoice]:
    if not raw:
        return []
    try:
        return TypeAdapter(list[ImportColumnChoice]).validate_python(json.loads(raw))
    except (ValueError, ValidationError):
        raise _choice_error("INVALID", "Choose what to do with every column.") from None


def _choice_error(code: str, message: str) -> AppError:
    return AppError(
        ErrorCode.VALIDATION_ERROR, message, 422, details=[{"field": "columns", "code": code, "message": message}]
    )


def _apply_choices(
    db: Session,
    actor: User,
    project_id: uuid.UUID,
    rows: list[tuple[int, tuple[object, ...]]],
    plan: ColumnPlan,
    fields: list[LeadField],
    choices: list[ImportColumnChoice],
    ip_address: str | None,
) -> list[str]:
    """Fill the plan with what the person chose, add the new fields, and return the columns left out."""
    chosen = {choice.index: choice for choice in choices}
    open_columns = [index for index in plan.unknown if index not in chosen]
    if open_columns:
        names = [plan.names[index] or f"Column {column_letter(index)}" for index in open_columns]
        raise AppError(
            ErrorCode.UNKNOWN_COLUMNS,
            f"This project has no field for: {', '.join(names)}.",
            409,
            details=[{"field": "columns", "code": "UNKNOWN_COLUMN", "message": name} for name in names],
        )
    left_out: list[str] = []
    free = {target.key for target in free_targets(plan, fields)}
    new_columns: list[tuple[int, CreateLeadFieldRequest]] = []
    for index in plan.unknown:
        choice = chosen[index]
        name = plan.names[index] or f"Column {column_letter(index)}"
        if choice.action == "skip":
            left_out.append(name)
        elif choice.action == "use" and choice.target == NOTES:
            plan.notes.append(index)
        elif choice.action == "use":
            if choice.target not in free:
                raise _choice_error("TAKEN", f"Choose another place for {name}. That one is already filled.")
            free.discard(choice.target)
            if choice.target.startswith("field:"):
                plan.extra[index] = choice.target.removeprefix("field:")
            else:
                plan.common[index] = choice.target
        else:
            values = column_values(rows, plan, index)
            options = distinct_values(values) if choice.field_type in OPTION_TYPES else None
            try:
                payload = CreateLeadFieldRequest(
                    project_id=project_id, label=choice.label or "", field_type=choice.field_type, options=options
                )
            except ValidationError:
                raise _choice_error("LABEL", f"Give the new field for {name} a name of 2 to 40 letters.") from None
            new_columns.append((index, payload))
    missing = [label for key, label in (("full_name", "Name"), ("mobile", "Mobile")) if key not in plan.common.values()]
    if missing:
        raise file_error("MISSING_COLUMN", f"Which column is the {' and the '.join(missing)}? Every lead needs both.")
    # All of them or none: the last one saves.
    for index, payload in new_columns:
        plan.extra[index] = create_field(db, actor, payload, ip_address, commit=False).key
    if new_columns:
        db.commit()
    return left_out


def check_import_file(
    db: Session, *, actor: User, project_id: uuid.UUID, file_bytes: bytes, filename: str
) -> ImportCheck:
    """Look at a file without saving anything: what is known, and a suggestion for the rest."""
    accessible_project(db, actor, project_id, manage=False)
    rows = read_rows(file_bytes, filename)
    fields = active_fields_for_project(db, project_id)
    plan = plan_columns(rows, fields)
    can_add = has_permission(actor, "lead_fields.manage")
    return ImportCheck(
        rows=min(len(rows) - plan.header_at - 1, MAX_ROWS),
        is_cut=len(rows) - plan.header_at - 1 > MAX_ROWS,
        matched=[plan.names[index] for index in sorted({**plan.common, **plan.extra} | dict.fromkeys(plan.notes))],
        columns=suggest_columns(rows, plan, fields, can_add_fields=can_add),
        targets=[*free_targets(plan, fields), ImportFieldTarget(key=NOTES, label="Call notes", is_required=False)],
        can_add_fields=can_add,
    )


def import_leads_from_file(
    db: Session,
    *,
    actor: User,
    project_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    ip_address: str | None,
    owner_ids: list[uuid.UUID] | None = None,
    share_in_turn: bool = False,
    choices: list[ImportColumnChoice] | None = None,
) -> ImportLeadsResult:
    run = _import_rows(
        db,
        actor=actor,
        project_id=project_id,
        file_bytes=file_bytes,
        filename=filename,
        ip_address=ip_address,
        owner_ids=owner_ids or [],
        share_in_turn=share_in_turn,
        choices=choices or [],
    )
    return run.result


def preview_import(
    db: Session,
    *,
    actor: User,
    project_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    owner_ids: list[uuid.UUID],
    share_in_turn: bool,
    choices: list[ImportColumnChoice],
) -> ImportPreview:
    """Run the real import and take everything back, so the preview can never say something else."""
    try:
        with Session(
            bind=db.connection(), autoflush=False, expire_on_commit=False, join_transaction_mode="create_savepoint"
        ) as trial:
            person = trial.get(User, actor.id)
            assert person is not None
            run = _import_rows(
                trial,
                actor=person,
                project_id=project_id,
                file_bytes=file_bytes,
                filename=filename,
                ip_address=None,
                owner_ids=owner_ids,
                share_in_turn=share_in_turn,
                choices=choices,
            )
            return _describe(trial, project_id, run, choices)
    finally:
        db.rollback()


def _describe(db: Session, project_id: uuid.UUID, run: ImportRun, choices: list[ImportColumnChoice]) -> ImportPreview:
    """Every row of the file as a line of a table, with what happens to it."""
    plan = run.plan
    fields = {field.key: field for field in active_fields_for_project(db, project_id)}
    new_at = {choice.index for choice in choices if choice.action == "new"}
    labels = {index: TARGET_LABELS.get(key, "Call notes") for index, key in plan.common.items()}
    labels |= {index: fields[key].label for index, key in plan.extra.items() if key in fields}
    labels |= dict.fromkeys(plan.notes, "Call notes")
    # Name and mobile first, so they stay in sight. The others keep the order of the file.
    first = [index for key in ("full_name", "mobile") for index, target in plan.common.items() if target == key]
    order = first + [index for index in sorted(labels) if index not in first]

    leads = dict(run.saved)
    names = user_names(db, {lead.owner_id for lead in leads.values()})
    errors = {error.row: error.message for error in run.errors}
    repeats = {repeat.row: repeat for repeat in run.result.repeat_enquiries}
    lines: list[ImportPreviewRow] = []
    for row, cells in run.rows[:MAX_ROWS]:
        lead, repeat = leads.get(row), repeats.get(row)
        texts = [shown_cell(cells[index]) if index < len(cells) else "" for index in order]
        if lead is not None:
            result, note, owner = "new", "", names.get(lead.owner_id, "")
            texts = [_as_saved(lead, plan, index, text) for index, text in zip(order, texts, strict=True)]
        elif repeat is not None:
            result, note, owner = "repeat", f"Already {repeat.lead_number}. Asked again.", repeat.owner_name
        elif row in errors:
            result, note, owner = "left_out", errors[row], ""
        else:
            continue
        lines.append(ImportPreviewRow(row=row, result=result, note=note, owner_name=owner, cells=texts))
    return ImportPreview(
        created=run.result.created,
        skipped=run.result.skipped,
        repeated=len(repeats),
        columns=[
            ImportPreviewColumn(label=labels[index], file_name=plan.names[index], is_new=index in new_at)
            for index in order
        ],
        rows=lines,
        ignored_columns=run.result.ignored_columns,
    )


def _as_saved(lead: Lead, plan: ColumnPlan, index: int, text: str) -> str:
    """The value the lead really got: a date that could not be read shows as empty here, not as a surprise later."""
    if index in plan.extra:
        value = (lead.extra_values or {}).get(plan.extra[index])
    elif index in plan.common:
        value = getattr(lead, plan.common[index])
    else:
        return text
    if value is None or not text:
        return ""
    if plan.common.get(index) == "priority":
        return _PRIORITY_LABELS.get(str(value), str(value))
    if plan.common.get(index) == "status":
        return str(value).replace("_", " ").title()
    if isinstance(value, list):
        return ", ".join(map(str, value))
    if isinstance(value, Decimal):
        return f"{value.normalize():f}"
    if isinstance(value, datetime):
        value = value.astimezone(IST)
    return value.strftime("%d %b %Y") if isinstance(value, date) else str(value)


def _import_rows(
    db: Session,
    *,
    actor: User,
    project_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    ip_address: str | None,
    owner_ids: list[uuid.UUID],
    share_in_turn: bool,
    choices: list[ImportColumnChoice],
) -> ImportRun:
    project = db.get(Project, project_id)
    if project is None:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Choose a project.", 422)
    company_id = project.company_id
    if share_in_turn:
        if ASSIGN_PERMISSION not in get_permission_keys(db, actor.id):
            raise AppError(ErrorCode.FORBIDDEN, "You cannot assign leads to other users.", 403)
        # Nobody at work: the leads wait with the person who uploads them.
        owners = available_salespeople(db, project)
    else:
        owners = _import_owners(db, actor, company_id, owner_ids)
    rows = read_rows(file_bytes, filename)
    fields = active_fields_for_project(db, project_id)
    plan = plan_columns(rows, fields)
    ignored_columns = _apply_choices(db, actor, project_id, rows, plan, fields, choices, ip_address)
    fields = active_fields_for_project(db, project_id)
    notes_key = notes_field_key(fields)
    column_common, column_extra, note_indexes = plan.common, plan.extra, plan.notes
    rows = rows[plan.header_at + 1 :]

    created = 0
    saved: list[tuple[int, Lead]] = []
    skipped = 0
    errors: list[ImportLeadError] = []
    repeats: list[ImportRepeatEnquiry] = []
    known_leads = _known_leads(db, company_id)
    # Go on where the last import stopped, or a small file every day would always start with the same person.
    owners = in_turn(db, project_id, owners)

    for position, (row_offset, row) in enumerate(rows):
        if position >= MAX_ROWS:
            errors.append(ImportLeadError(row=row_offset, message=f"Stopped after {MAX_ROWS} rows."))
            break

        values: dict[str, object] = {}
        for index, field_name in column_common.items():
            if index < len(row) and row[index] is not None and str(row[index]).strip() != "":
                values[field_name] = row[index]

        full_name = cell_text(values.get("full_name"))
        mobile = cell_phone(values.get("mobile"))
        if not full_name and not mobile:
            continue
        if shortened_number(values.get("mobile")):
            skipped += 1
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message="Excel shortened this phone number. Format the column as Text, then save and import again.",
                    name=full_name,
                    mobile=str(values["mobile"]).strip(),
                )
            )
            continue
        if not full_name or not mobile:
            skipped += 1
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message="Name and phone are required.",
                    name=full_name,
                    mobile=mobile,
                )
            )
            continue

        fields_by_key = {field.key: field for field in fields}
        extras: dict[str, Any] = {}
        for index, key in column_extra.items():
            if index >= len(row):
                continue
            text = cell_text(row[index])
            if text is None:
                continue
            field_def = fields_by_key.get(key)
            if field_def is not None and field_def.field_type == "number":
                match = re.search(r"-?\d+(?:\.\d+)?", text.replace(",", ""))
                if match:
                    extras[key] = match.group(0)
                continue
            if field_def is not None and field_def.field_type == "date":
                parsed = parse_datetime(row[index])
                if parsed is not None:
                    extras[key] = parsed.date().isoformat()
                continue
            if field_def is not None and field_def.options:
                text = _match_options(field_def, text)
            extras[key] = text

        note_parts: list[str] = []
        for index in note_indexes:
            if index >= len(row):
                continue
            text = cell_text(row[index])
            if text:
                # A column put here by hand keeps its name, or "3" would mean nothing.
                note_parts.append(
                    f"{plan.names[index]}: {text}" if index in plan.unknown and plan.names[index] else text
                )
        if note_parts:
            merged = "\n\n".join(note_parts)
            if notes_key:
                extras[notes_key] = merged
            else:
                existing_summary = cell_text(values.get("call_summary")) or ""
                values["call_summary"] = f"{existing_summary}\n\n{merged}".strip() if existing_summary else merged

        priority = _map_priority(values.get("priority"))
        status_raw = _map_status_raw(values.get("status"))
        enquiry_at = parse_datetime(values.get("enquiry_date"))
        expected = parse_decimal(values.get("expected_value"))
        order_amount = parse_decimal(values.get("order_amount"))
        email = cell_text(values.get("email"))
        city = cell_text(values.get("city"))
        company_name = cell_text(values.get("company_name"))
        requirement = cell_text(values.get("requirement"))
        lead_source = cell_text(values.get("lead_source"))
        alternate_mobile = cell_phone(values.get("alternate_mobile"))
        address = cell_text(values.get("address"))
        reference_name = cell_text(values.get("reference_name"))
        call_summary = cell_text(values.get("call_summary"))

        # Resolve status against pipeline; fall back to entry stage.
        status_for_create: str | None = None
        if status_raw:
            try:
                status_for_create = assert_stage_key(db, project_id, status_raw)
            except AppError:
                status_for_create = entry_stage_key(db, project_id)
        # Won and lost leads need no reminder.
        follow_at = None
        if status_for_create is None or not is_closed_stage(db, project_id, status_for_create):
            follow_at = _followup_time(parse_datetime(values.get("next_followup_at")))

        try:
            payload = CreateLeadRequest(
                full_name=full_name,
                mobile=mobile,
                alternate_mobile=alternate_mobile,
                address=address,
                reference_name=reference_name,
                email=email,
                company_name=company_name,
                city=city,
                requirement=requirement,
                expected_value=expected,
                order_amount=order_amount,
                enquiry_date=enquiry_at.date() if enquiry_at else None,
                call_summary=call_summary,
                lead_source=lead_source,
                project_id=project_id,
                owner_id=owners[created % len(owners)] if owners else None,
                status=status_for_create,
                priority=priority,
                next_followup_at=follow_at,
                extra_values=extras or None,
            )
        except ValidationError as exc:
            skipped += 1
            first = exc.errors()[0] if exc.errors() else {}
            message = str(first.get("msg") or "Invalid row data.").removeprefix("Value error, ")
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message=message,
                    name=full_name,
                    mobile=mobile,
                )
            )
            continue

        existing = db.get(Lead, known_leads[payload.mobile]) if payload.mobile in known_leads else None
        if existing is not None:
            holder = db.get(User, existing.owner_id)
            holder_name = "a former member" if holder is None else holder.full_name
            if enquiry_at is not None and record_repeat_enquiry(
                db,
                actor=actor,
                lead=existing,
                asked_on=enquiry_at.date(),
                source=lead_source,
                requirement=requirement,
                ip_address=ip_address,
            ):
                repeats.append(
                    ImportRepeatEnquiry(
                        row=row_offset,
                        lead_number=existing.lead_number,
                        owner_name=holder_name,
                        is_closed=is_closed_stage(db, existing.project_id, existing.status),
                    )
                )
                continue
            skipped += 1
            twin = next((row for row, lead in saved if lead.id == existing.id), None)
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message=(
                        f"Already saved as {existing.lead_number}, with {holder_name}."
                        if twin is None
                        else f"Same number as row {twin}."
                    ),
                    name=full_name,
                    mobile=mobile,
                )
            )
            continue

        try:
            lead = create_lead(db, actor=actor, payload=payload, ip_address=ip_address, imported=True)
            created += 1
            saved.append((row_offset, lead))
            known_leads[payload.mobile] = lead.id
        except AppError as exc:
            skipped += 1
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message=exc.message,
                    name=full_name,
                    mobile=mobile,
                )
            )
        except Exception:  # noqa: BLE001
            logger.exception("import_row_failed", extra={"row": row_offset})
            skipped += 1
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message="Could not import this row.",
                    name=full_name,
                    mobile=mobile,
                )
            )

    given = Counter(lead.owner_id for _row, lead in saved)
    given.pop(actor.id, None)
    for owner_id, count in given.items():
        text = f"{count} new lead{'' if count == 1 else 's'} on {project.name}, from a file."
        only = next(lead for _row, lead in saved if lead.owner_id == owner_id) if count == 1 else None
        notify(db, user_id=owner_id, kind=NEW_LEAD, text=text, lead=only)
    db.commit()

    result = ImportLeadsResult(
        created=created,
        skipped=skipped,
        errors=errors[:50],
        repeat_enquiries=repeats,
        ignored_columns=ignored_columns,
        headers_seen=[name for name in plan.names if name],
    )
    return ImportRun(result=result, saved=saved, errors=errors, plan=plan, rows=rows)
