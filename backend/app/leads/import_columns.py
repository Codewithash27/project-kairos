"""Work out what every column of an imported file is, and suggest something for the ones nobody knows."""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Callable
from difflib import SequenceMatcher

from app.lead_fields.models import LeadField
from app.leads.import_files import (
    HEADER_SEARCH_ROWS,
    MAX_ROWS,
    cell_phone,
    cell_text,
    is_blank,
    parse_datetime,
    parse_decimal,
    shown_cell,
)
from app.leads.schemas import ImportColumn, ImportFieldTarget, ImportSuggestion

COMMON_ALIASES: dict[str, str] = {
    "name": "full_name",
    "contact person": "full_name",
    "full name": "full_name",
    "phone": "mobile",
    "phone number": "mobile",
    "phone no": "mobile",
    "contact number": "mobile",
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

# Row counters and ids of other systems: left out without asking.
ROW_IDS = frozenset({"id", "lead id", "sr.no", "sr no", "s.no", "s no"})

NOTES = "notes"

# What a column can be put into by hand, in the order of the lead form.
TARGET_LABELS: dict[str, str] = {
    "full_name": "Name",
    "mobile": "Mobile",
    "alternate_mobile": "Alternate mobile",
    "email": "Email",
    "company_name": "Company",
    "city": "City",
    "address": "Address",
    "requirement": "Requirement",
    "lead_source": "Lead source",
    "reference_name": "Reference",
    "expected_value": "Expected value",
    "order_amount": "Order amount",
    "enquiry_date": "Enquiry date",
    "next_followup_at": "Next follow-up",
    "priority": "Priority",
    "status": "Status",
}

# Names that probably mean one of the fields above. Only suggested, the person decides.
_HINTS: dict[str, tuple[str, ...]] = {
    "customer": ("full_name",),
    "customer name": ("full_name",),
    "client": ("full_name",),
    "client name": ("full_name",),
    "lead name": ("full_name",),
    "student name": ("full_name",),
    "contact name": ("full_name",),
    "contact": ("mobile", "full_name"),
    "whatsapp": ("mobile", "alternate_mobile"),
    "whatsapp no": ("mobile", "alternate_mobile"),
    "whatsapp number": ("mobile", "alternate_mobile"),
    "cell": ("mobile", "alternate_mobile"),
    "alternate number": ("alternate_mobile",),
    "alternate mobile": ("alternate_mobile",),
    "alternate no": ("alternate_mobile",),
    "other number": ("alternate_mobile",),
    "email address": ("email",),
    "mail": ("email",),
    "organisation": ("company_name",),
    "organization": ("company_name",),
    "business name": ("company_name",),
    "area": ("city",),
    "town": ("city",),
    "address": ("address",),
    "message": ("requirement",),
    "product": ("requirement",),
    "service": ("requirement",),
    "interested in": ("requirement",),
    "looking for": ("requirement",),
    "came from": ("lead_source",),
    "heard from": ("lead_source",),
    "campaign": ("lead_source",),
    "reference": ("reference_name",),
    "referred by": ("reference_name",),
    "date": ("enquiry_date",),
    "lead date": ("enquiry_date",),
    "created": ("enquiry_date",),
    "created at": ("enquiry_date",),
    "submitted at": ("enquiry_date",),
    "timestamp": ("enquiry_date",),
    "deal value": ("expected_value",),
    "value": ("expected_value",),
    "comment": (NOTES,),
    "comments": (NOTES,),
    "note": (NOTES,),
    "notes": (NOTES,),
}

_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
_URL = re.compile(r"https?://\S+", re.I)
_NUMBER = re.compile(r"-?\d[\d,]*(\.\d+)?")
_PHONE = re.compile(r"\+?[0-9][0-9\s\-()]{7,18}")
_YES_NO = frozenset({"yes", "no", "true", "false"})
_MAX_OPTIONS = 20


@dataclasses.dataclass
class ColumnPlan:
    """Column positions of the file and what is in them."""

    header_at: int
    names: list[str]
    common: dict[int, str] = dataclasses.field(default_factory=dict)
    extra: dict[int, str] = dataclasses.field(default_factory=dict)
    notes: list[int] = dataclasses.field(default_factory=list)
    # Columns with data that match nothing.
    unknown: list[int] = dataclasses.field(default_factory=list)


def norm_header(value: object) -> str:
    if value is None:
        return ""
    text = " ".join(str(value).replace("_", " ").strip().lower().split())
    return text.rstrip(".")


def is_note_header(header: str) -> bool:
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


def notes_field_key(fields: list[LeadField]) -> str | None:
    by_label = {norm_header(field.label): field.key for field in fields}
    for label in ("follow-up notes", "follow up notes", "call summary", "remarks"):
        if label in by_label:
            return by_label[label]
    for key in ("follow_up_notes", "followup_notes", "call_summary", "remarks"):
        if any(field.key == key for field in fields):
            return key
    return None


def extra_key_for_header(header: str, fields: list[LeadField]) -> str | None:
    if not header or header in COMMON_ALIASES or is_note_header(header):
        return None
    # Skip identifiers / unused
    if header in ROW_IDS:
        return None
    by_label = {norm_header(field.label): field.key for field in fields}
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


def column_letter(index: int) -> str:
    letters = ""
    index += 1
    while index:
        index, rest = divmod(index - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


def _find_header(rows: list[tuple[int, tuple[object, ...]]], fields: list[LeadField]) -> int:
    """The first row with two or more known column names. Reports often have a title above them."""
    for at, (_, row) in enumerate(rows[:HEADER_SEARCH_ROWS]):
        headers = [norm_header(cell) for cell in row]
        known = sum(1 for name in headers if name in COMMON_ALIASES or extra_key_for_header(name, fields))
        if known >= 2:
            return at
    # Otherwise the first row that fills more than one cell, not a lone title.
    for at, (_, row) in enumerate(rows[:HEADER_SEARCH_ROWS]):
        if sum(1 for cell in row if not is_blank(cell)) > 1:
            return at
    return 0


def plan_columns(rows: list[tuple[int, tuple[object, ...]]], fields: list[LeadField]) -> ColumnPlan:
    header_at = _find_header(rows, fields)
    header_row = rows[header_at][1]
    body = rows[header_at + 1 : header_at + 1 + MAX_ROWS]
    width = max(len(header_row), *(len(row) for _, row in body)) if body else len(header_row)
    names = [
        "" if index >= len(header_row) or is_blank(header_row[index]) else " ".join(str(header_row[index]).split())[:60]
        for index in range(width)
    ]
    plan = ColumnPlan(header_at=header_at, names=names)
    for index, name in enumerate(names):
        header = norm_header(name)
        if header in ROW_IDS:
            continue
        if is_note_header(header):
            plan.notes.append(index)
            continue
        common = COMMON_ALIASES.get(header)
        # Two columns for one place: the second is asked about, it must not overwrite the first.
        if common and common not in plan.common.values():
            plan.common[index] = common
            continue
        extra_key = extra_key_for_header(header, fields)
        if extra_key and extra_key not in plan.extra.values():
            plan.extra[index] = extra_key
            continue
        if any(index < len(row) and not is_blank(row[index]) for _, row in body):
            plan.unknown.append(index)
    return plan


def column_values(rows: list[tuple[int, tuple[object, ...]]], plan: ColumnPlan, index: int) -> list[object]:
    body = rows[plan.header_at + 1 : plan.header_at + 1 + MAX_ROWS]
    return [row[index] for _, row in body if index < len(row) and not is_blank(row[index])]


def distinct_values(values: list[object]) -> list[str]:
    found: dict[str, str] = {}
    for value in values:
        text = " ".join((cell_text(value) or "").split())
        if text:
            found.setdefault(text.casefold(), text)
    return list(found.values())


def _fitting_types(values: list[object]) -> list[str]:
    """Field types that can hold every value of the column, the best one first."""
    texts = [" ".join((cell_text(value) or "").split()) for value in values]

    def every(test: Callable[[str], object]) -> bool:
        return all(test(text) for text in texts)

    fitting: list[str] = []
    if every(lambda text: text.lower() in _YES_NO):
        fitting.append("check")
    if every(_EMAIL.fullmatch):
        fitting.append("email")
    if every(_URL.fullmatch):
        fitting.append("url")
    # A plain phone number is a phone, 411001 is a number.
    if every(lambda text: _PHONE.fullmatch(text) and len(cell_phone(text) or "") in range(10, 14)):
        fitting.append("phone")
    # 00123 is a code: as a number it would lose the zeros.
    if every(lambda text: _NUMBER.fullmatch(text) and not re.match(r"-?0\d", text)):
        fitting.append("number")
    if all(parse_datetime(value) is not None for value in values):
        fitting.append("date")
    options = distinct_values(values)
    short = all(len(option) <= 80 for option in options)
    if short and len(texts) >= 10 and len(options) <= 8 and len(options) * 3 <= len(texts):
        fitting.append("select")
    fitting.append("area" if any(len(text) > 120 for text in texts) else "text")
    if short and len(options) <= _MAX_OPTIONS and "select" not in fitting:
        fitting.append("select")
    if "text" not in fitting:
        fitting.append("text")
    return fitting


def _likeness(one: str, other: str) -> float:
    return SequenceMatcher(None, one, other).ratio()


def _target_by_name(header: str, free: set[str], fields: list[LeadField]) -> str | None:
    for target in _HINTS.get(header, ()):
        if target in free:
            return target
    alias = COMMON_ALIASES.get(header)
    if alias == "mobile" and "alternate_mobile" in free:
        return "alternate_mobile"
    # Spelling mistakes: "Moblie No", "Requirment".
    names = {name: target for name, target in COMMON_ALIASES.items() if len(name) > 4}
    names |= {norm_header(item.label): f"field:{item.key}" for item in fields}
    best = max(names, key=lambda name: _likeness(header, name), default=None)
    if best is not None and len(header) > 4 and _likeness(header, best) >= 0.85 and names[best] in free:
        return names[best]
    return None


def _target_by_content(values: list[object], free: set[str]) -> str | None:
    texts = [cell_text(value) or "" for value in values]
    if "mobile" in free and sum(1 for text in texts if len(cell_phone(text) or "") in (10, 12)) * 5 >= len(texts) * 4:
        return "mobile"
    if "email" in free and all(_EMAIL.fullmatch(text) for text in texts):
        return "email"
    return None


def _holds(target: str, values: list[object]) -> bool:
    """Would the values survive in that field? A wrong suggestion is worse than none."""
    if target == "mobile":
        # A few wrong numbers are normal. Those rows are listed, the others must not be lost.
        good = sum(1 for value in values if len(cell_phone(value) or "") in range(10, 14))
        return good * 2 >= len(values)
    if target == "alternate_mobile":
        return all(len(cell_phone(value) or "") in range(10, 14) for value in values)
    if target == "email":
        return all(_EMAIL.fullmatch(cell_text(value) or "") for value in values)
    if target in {"enquiry_date", "next_followup_at"}:
        return all(parse_datetime(value) is not None for value in values)
    if target in {"expected_value", "order_amount"}:
        return all(parse_decimal(value) is not None for value in values)
    return True


def free_targets(plan: ColumnPlan, fields: list[LeadField]) -> list[ImportFieldTarget]:
    used = set(plan.common.values())
    targets = [
        ImportFieldTarget(key=key, label=label, is_required=key in {"full_name", "mobile"})
        for key, label in TARGET_LABELS.items()
        if key not in used
    ]
    filled = set(plan.extra.values())
    for item in fields:
        if item.key not in filled and item.key != notes_field_key(fields):
            targets.append(ImportFieldTarget(key=f"field:{item.key}", label=item.label, is_required=False))
    return targets


def suggest_columns(
    rows: list[tuple[int, tuple[object, ...]]],
    plan: ColumnPlan,
    fields: list[LeadField],
    *,
    can_add_fields: bool,
) -> list[ImportColumn]:
    free = {target.key for target in free_targets(plan, fields)}
    columns: list[ImportColumn] = []
    # WhatsApp is the mobile number only when no other column is.
    for index in sorted(plan.unknown, key=lambda at: (norm_header(plan.names[at]).startswith("whatsapp"), at)):
        name = plan.names[index]
        values = column_values(rows, plan, index)
        types = _fitting_types(values)
        target = _target_by_name(norm_header(name), free | {NOTES}, fields) or _target_by_content(values, free)
        if target is not None and target != NOTES and not _holds(target, values):
            target = None
        if target is not None:
            action = "use"
            free.discard(target)
        elif not name:
            action = "skip"
        elif can_add_fields:
            action = "new"
        else:
            # Someone else has to add the field, but nothing gets lost meanwhile.
            action, target = "use", NOTES
        columns.append(
            ImportColumn(
                index=index,
                name=name or f"Column {column_letter(index)}",
                samples=[text[:60] for text in dict.fromkeys(map(shown_cell, values)) if text][:3],
                filled=len(values),
                field_types=types,
                suggestion=ImportSuggestion(
                    action=action, target=target, label=name[:40] if name else None, field_type=types[0]
                ),
            )
        )
    return sorted(columns, key=lambda column: column.index)
