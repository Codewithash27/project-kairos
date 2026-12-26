"""Read Excel and CSV files and create leads for a project."""

from __future__ import annotations

import csv
import io
import logging
import re
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access.rbac import users_with_permission
from app.common.exceptions import AppError, ErrorCode
from app.common.mobile import normalize_lead_mobile
from app.lead_fields.models import LeadField
from app.lead_fields.service import active_fields_for_project
from app.leads.models import Lead
from app.leads.outcome import IST
from app.leads.schemas import (
    CreateLeadRequest,
    ImportLeadError,
    ImportLeadsResult,
    ImportRepeatEnquiry,
    LeadPriority,
    normalize_priority,
    normalize_status,
)
from app.leads.service import ASSIGN_PERMISSION, create_lead, record_repeat_enquiry
from app.organization.models import Project
from app.permissions.service import get_permission_keys
from app.pipeline.service import assert_stage_key, entry_stage_key, is_closed_stage
from app.team.service import in_turn
from app.users.models import User

logger = logging.getLogger("app.leads.import")

_MAX_BYTES = 5 * 1024 * 1024
_MAX_ROWS = 500

_COMMON_ALIASES: dict[str, str] = {
    "name": "full_name",
    "contact person": "full_name",
    "full name": "full_name",
    "phone": "mobile",
    "phone number": "mobile",
    "mobile": "mobile",
    "mobile number": "mobile",
    "mobile no": "mobile",
    "mobile no.": "mobile",
    "contact no": "mobile",
    "contact no.": "mobile",
    "email": "email",
    "email id": "email",
    "city": "city",
    "location": "city",
    "company": "company_name",
    "company name": "company_name",
    "school name": "company_name",
    "requirement": "requirement",
    "requirement type": "requirement",
    "requirement details": "requirement",
    "lead source": "lead_source",
    "source": "lead_source",
    "amount": "expected_value",
    "expected value": "expected_value",
    "order amount": "order_amount",
    "order value": "order_amount",
    "priority": "priority",
    "warm": "priority",
    "prority": "priority",
    "lead status": "status",
    "status": "status",
    "converted": "status",
    "enquiry date": "enquiry_date",
    "enquiry": "enquiry_date",
    "created time": "enquiry_date",
    "call summary": "call_summary",
    "next follow-up": "next_followup_at",
    "next follow up": "next_followup_at",
    "follow-up date": "next_followup_at",
    "follow up date": "next_followup_at",
}

_NOTE_ALIASES = frozenset(
    {
        "follow-up",
        "follow up",
        "follow-up notes",
        "follow up notes",
        "followup comments",
        "followup comments ",
        "discussion summary",
        "remarks",
    }
)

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

# Row counters and ids of other systems: left out without asking.
_ROW_IDS = frozenset({"id", "lead id", "sr.no", "sr no", "s.no", "s no"})

_PRIORITY_ALIASES = {
    "hot": "high",
    "warm": "medium",
    "cold": "low",
    "high": "high",
    "medium": "medium",
    "low": "low",
}


def _norm_header(value: object) -> str:
    if value is None:
        return ""
    text = " ".join(str(value).replace("_", " ").strip().lower().split())
    return text.rstrip(".")


def _is_note_header(header: str) -> bool:
    if not header:
        return False
    if header.startswith("next follow"):
        return False
    if header in _NOTE_ALIASES:
        return True
    if header.startswith("followup comment") or header.startswith("follow-up comment"):
        return True
    if header.startswith("discussion summary"):
        return True
    return False


def _cell_text(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value).rstrip("0").rstrip(".")
    if isinstance(value, int):
        return str(value)
    text = str(value).strip()
    return text or None


def _cell_phone(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, float):
        if abs(value - round(value)) < 1e-9:
            return str(int(round(value)))
        text = _cell_text(value)
        return None if text is None else "".join(ch for ch in text if ch.isdigit()) or None
    if isinstance(value, int):
        return str(value)
    text = _cell_text(value)
    if text is None:
        return None
    digits = "".join(ch for ch in text if ch.isdigit())
    return digits or None


def _shortened_number(value: object) -> bool:
    """Excel saves a long number to CSV as 9.87654E+09, and the last digits are gone."""
    return isinstance(value, str) and re.fullmatch(r"\s*\d(\.\d+)?E\+?\d+\s*", value, re.I) is not None


def _parse_decimal(value: object) -> Decimal | None:
    text = _cell_text(value)
    if text is None:
        return None
    cleaned = text.replace(",", "").replace("₹", "").replace("Rs", "").replace("rs", "").strip()
    try:
        amount = Decimal(cleaned)
    except InvalidOperation:
        return None
    if amount < 0:
        return None
    return amount


def _parse_datetime(value: object) -> datetime | None:
    """Dates in the sheet are Indian time. Excel does not store a time zone."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=IST)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, 0, 0, tzinfo=IST)
    text = _cell_text(value)
    if text is None:
        return None
    # 2026-12-24T18:30:00+05:30, as lead forms and ad tools write it.
    if re.match(r"^\d{4}-\d{2}-\d{2}T", text):
        try:
            moment = datetime.fromisoformat(re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", text.replace("Z", "+00:00")))
        except ValueError:
            return None
        return moment.astimezone(IST) if moment.tzinfo else moment.replace(tzinfo=IST)
    for fmt in (
        "%Y-%m-%d",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%d/%m/%Y",
        "%d/%m/%y",
        "%d-%m-%Y",
        "%d-%m-%y",
        "%d/%m/%Y %H:%M",
        "%d/%m/%Y %I:%M %p",
        "%d/%m/%Y - %I:%M %p",
        "%d/%m/%Y - %H:%M",
    ):
        try:
            return datetime.strptime(text, fmt).replace(tzinfo=IST)
        except ValueError:
            continue
    match = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})", text)
    if match:
        day, month, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
        if year < 100:
            year += 2000
        try:
            return datetime(year, month, day, 0, 0, tzinfo=IST)
        except ValueError:
            return None
    return None


def _map_priority(raw: object) -> LeadPriority:
    text = (_cell_text(raw) or "").strip().lower()
    mapped = _PRIORITY_ALIASES.get(text)
    if mapped in ("low", "medium", "high"):
        return mapped  # type: ignore[return-value]
    return normalize_priority(text or "medium")  # type: ignore[return-value]


def _map_status_raw(raw: object) -> str | None:
    text = (_cell_text(raw) or "").strip().lower()
    if not text:
        return None
    if text in _STATUS_ALIASES:
        return _STATUS_ALIASES[text]
    return normalize_status(text)


def _notes_field_key(fields: list[LeadField]) -> str | None:
    by_label = {_norm_header(field.label): field.key for field in fields}
    for label in ("follow-up notes", "follow up notes", "call summary", "remarks"):
        if label in by_label:
            return by_label[label]
    for key in ("follow_up_notes", "followup_notes", "call_summary", "remarks"):
        if any(field.key == key for field in fields):
            return key
    return None


def _extra_key_for_header(header: str, fields: list[LeadField]) -> str | None:
    if not header or header in _COMMON_ALIASES or _is_note_header(header):
        return None
    # Skip identifiers / unused
    if header in _ROW_IDS:
        return None
    by_label = {_norm_header(field.label): field.key for field in fields}
    if header in by_label:
        return by_label[header]
    # common column names
    soft = {
        "qty": "quantity",
        "quantity": "quantity",
        "product": "product",
        "payment": "payment",
        "call time": "call time",
        "enquiry received": "enquiry date",
        "enquiry date": "enquiry date",
        "order status": "order status",
        "ordering information": "ordering information",
        "interested product": "interested product",
    }
    target_label = soft.get(header, header)
    if target_label in by_label:
        return by_label[target_label]
    # match by key slug-ish
    slug = header.replace(" ", "_").replace("-", "_")
    for field in fields:
        if field.key == slug:
            return field.key
    return None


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


def _file_error(code: str, message: str) -> AppError:
    return AppError(
        ErrorCode.VALIDATION_ERROR, message, 422, details=[{"field": "file", "code": code, "message": message}]
    )


def _csv_rows(file_bytes: bytes) -> Iterator[tuple[object, ...]]:
    text = None
    # utf-16: lead exports of ad tools. cp1252: "CSV" saved by Excel on Windows.
    encodings = ("utf-16",) if file_bytes[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252")
    for encoding in encodings:
        try:
            text = file_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if text is None or "\x00" in text:
        raise _file_error("INVALID_FILE", "Could not read that CSV file. Save it as CSV UTF-8 and try again.")
    first_line = text.lstrip().split("\n", 1)[0]
    delimiter = max(",;\t", key=first_line.count)
    try:
        for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter):
            yield tuple(cell if cell.strip() else None for cell in row)
    except csv.Error:
        raise _file_error("INVALID_FILE", "Could not read that CSV file. Save it as CSV UTF-8 and try again.") from None


def _excel_rows(file_bytes: bytes) -> Iterator[tuple[object, ...]]:
    try:
        workbook = load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
    except Exception as exc:  # noqa: BLE001
        raise _file_error("INVALID_FILE", "Could not read that Excel file.") from exc
    try:
        yield from workbook[workbook.sheetnames[0]].iter_rows(values_only=True)
    finally:
        workbook.close()


def _is_blank(cell: object) -> bool:
    return cell is None or str(cell).strip() == ""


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


def import_leads_from_file(
    db: Session,
    *,
    actor: User,
    project_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    ip_address: str | None,
    owner_ids: list[uuid.UUID] | None = None,
    allow_unknown_columns: bool = False,
) -> ImportLeadsResult:
    project = db.get(Project, project_id)
    if project is None:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Choose a project.", 422)
    company_id = project.company_id
    owners = _import_owners(db, actor, company_id, owner_ids or [])
    kind = filename.lower().rsplit(".", 1)[-1]
    if kind not in {"xlsx", "xlsm", "csv"}:
        raise _file_error("INVALID_TYPE", "Upload an Excel (.xlsx) or CSV file.")
    if len(file_bytes) > _MAX_BYTES:
        raise _file_error("TOO_LARGE", "File is too large (max 5 MB).")

    rows_iter = _csv_rows(file_bytes) if kind == "csv" else _excel_rows(file_bytes)
    header_row = next(rows_iter, None)
    if header_row is None:
        raise _file_error("EMPTY", "The file is empty.")
    headers = [_norm_header(cell) for cell in header_row]
    if not any(headers):
        raise _file_error("NO_HEADERS", "The first row must contain column headers.")
    # One row more than allowed, to know that the file goes on.
    rows: list[tuple[int, tuple[object, ...]]] = []
    for number, row in enumerate(rows_iter, start=2):
        if row and not all(_is_blank(cell) for cell in row):
            rows.append((number, row))
        if len(rows) > _MAX_ROWS:
            break

    fields = active_fields_for_project(db, project_id)
    notes_key = _notes_field_key(fields)
    column_common: dict[int, str] = {}
    column_extra: dict[int, str] = {}
    note_indexes: list[int] = []
    ignored_columns: list[str] = []
    for index, header in enumerate(headers):
        if not header:
            continue
        if _is_note_header(header):
            note_indexes.append(index)
            continue
        common = _COMMON_ALIASES.get(header)
        if common:
            column_common[index] = common
            continue
        extra_key = _extra_key_for_header(header, fields)
        if extra_key:
            column_extra[index] = extra_key
        elif header not in _ROW_IDS and any(index < len(row) and not _is_blank(row[index]) for _, row in rows):
            ignored_columns.append(" ".join(str(header_row[index]).split())[:60])

    missing = [
        label for label, field in (("Name", "full_name"), ("Mobile", "mobile")) if field not in column_common.values()
    ]
    if missing:
        raise _file_error("MISSING_COLUMN", f"The first row needs a {' and a '.join(missing)} column.")
    if ignored_columns and not allow_unknown_columns:
        raise AppError(
            ErrorCode.UNKNOWN_COLUMNS,
            f"This project has no field for: {', '.join(ignored_columns)}.",
            409,
            details=[{"field": "columns", "code": "UNKNOWN_COLUMN", "message": column} for column in ignored_columns],
        )

    created = 0
    skipped = 0
    errors: list[ImportLeadError] = []
    repeats: list[ImportRepeatEnquiry] = []
    known_leads = _known_leads(db, company_id)
    # Go on where the last import stopped, or a small file every day would always start with the same person.
    owners = in_turn(db, project_id, owners)

    for position, (row_offset, row) in enumerate(rows):
        if position >= _MAX_ROWS:
            errors.append(ImportLeadError(row=row_offset, message=f"Stopped after {_MAX_ROWS} rows."))
            break

        values: dict[str, object] = {}
        for index, field_name in column_common.items():
            if index < len(row) and row[index] is not None and str(row[index]).strip() != "":
                values[field_name] = row[index]

        full_name = _cell_text(values.get("full_name"))
        mobile = _cell_phone(values.get("mobile"))
        if not full_name and not mobile:
            continue
        if _shortened_number(values.get("mobile")):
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
            text = _cell_text(row[index])
            if text is None:
                continue
            field_def = fields_by_key.get(key)
            if field_def is not None and field_def.field_type == "number":
                match = re.search(r"-?\d+(?:\.\d+)?", text.replace(",", ""))
                if match:
                    extras[key] = match.group(0)
                continue
            if field_def is not None and field_def.field_type == "date":
                parsed = _parse_datetime(row[index])
                if parsed is not None:
                    extras[key] = parsed.date().isoformat()
                continue
            extras[key] = text

        note_parts: list[str] = []
        for index in note_indexes:
            if index >= len(row):
                continue
            text = _cell_text(row[index])
            if text:
                note_parts.append(text)
        if note_parts:
            merged = "\n\n".join(note_parts)
            if notes_key:
                extras[notes_key] = merged
            else:
                existing_summary = _cell_text(values.get("call_summary")) or ""
                values["call_summary"] = f"{existing_summary}\n\n{merged}".strip() if existing_summary else merged

        priority = _map_priority(values.get("priority"))
        status_raw = _map_status_raw(values.get("status"))
        enquiry_at = _parse_datetime(values.get("enquiry_date"))
        expected = _parse_decimal(values.get("expected_value"))
        order_amount = _parse_decimal(values.get("order_amount"))
        email = _cell_text(values.get("email"))
        city = _cell_text(values.get("city"))
        company_name = _cell_text(values.get("company_name"))
        requirement = _cell_text(values.get("requirement"))
        lead_source = _cell_text(values.get("lead_source"))
        call_summary = _cell_text(values.get("call_summary"))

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
            follow_at = _followup_time(_parse_datetime(values.get("next_followup_at")))

        try:
            payload = CreateLeadRequest(
                full_name=full_name,
                mobile=mobile,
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
            errors.append(
                ImportLeadError(
                    row=row_offset,
                    message=f"Already saved as {existing.lead_number}, with {holder_name}.",
                    name=full_name,
                    mobile=mobile,
                )
            )
            continue

        try:
            lead = create_lead(db, actor=actor, payload=payload, ip_address=ip_address, imported=True)
            created += 1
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

    return ImportLeadsResult(
        created=created,
        skipped=skipped,
        errors=errors[:50],
        repeat_enquiries=repeats,
        ignored_columns=ignored_columns,
        headers_seen=[h for h in headers if h],
    )
