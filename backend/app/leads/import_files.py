"""Read the rows and cells of an Excel or CSV file."""

from __future__ import annotations

import csv
import io
import re
from collections.abc import Iterator
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation

from openpyxl import load_workbook

from app.common.exceptions import AppError, ErrorCode
from app.leads.outcome import IST

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 500
# How far down the column names may start.
HEADER_SEARCH_ROWS = 10


def cell_text(value: object) -> str | None:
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


def shown_cell(value: object) -> str:
    """The cell as a person reads it. Excel keeps a plain date as midnight of that day."""
    if isinstance(value, datetime) and value.time() == time.min:
        value = value.date()
    if isinstance(value, date) and not isinstance(value, datetime):
        return value.strftime("%d %b %Y")
    return " ".join((cell_text(value) or "").split())


def cell_phone(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, float):
        if abs(value - round(value)) < 1e-9:
            return str(int(round(value)))
        text = cell_text(value)
        return None if text is None else "".join(ch for ch in text if ch.isdigit()) or None
    if isinstance(value, int):
        return str(value)
    text = cell_text(value)
    if text is None:
        return None
    digits = "".join(ch for ch in text if ch.isdigit())
    return digits or None


def shortened_number(value: object) -> bool:
    """Excel saves a long number to CSV as 9.87654E+09, and the last digits are gone."""
    return isinstance(value, str) and re.fullmatch(r"\s*\d(\.\d+)?E\+?\d+\s*", value, re.I) is not None


def parse_decimal(value: object) -> Decimal | None:
    text = cell_text(value)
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


def parse_datetime(value: object) -> datetime | None:
    """Dates in the sheet are Indian time. Excel does not store a time zone."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=IST)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, 0, 0, tzinfo=IST)
    text = cell_text(value)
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


def file_error(code: str, message: str) -> AppError:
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
        raise file_error("INVALID_FILE", "Could not read that CSV file. Save it as CSV UTF-8 and try again.")
    first_line = text.lstrip().split("\n", 1)[0]
    delimiter = max(",;\t", key=first_line.count)
    try:
        for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter):
            yield tuple(cell if cell.strip() else None for cell in row)
    except csv.Error:
        raise file_error("INVALID_FILE", "Could not read that CSV file. Save it as CSV UTF-8 and try again.") from None


def _excel_rows(file_bytes: bytes) -> Iterator[tuple[object, ...]]:
    try:
        workbook = load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
    except Exception as exc:  # noqa: BLE001
        raise file_error("INVALID_FILE", "Could not read that Excel file.") from exc
    try:
        yield from workbook[workbook.sheetnames[0]].iter_rows(values_only=True)
    finally:
        workbook.close()


def is_blank(cell: object) -> bool:
    return cell is None or str(cell).strip() == ""


def read_rows(file_bytes: bytes, filename: str) -> list[tuple[int, tuple[object, ...]]]:
    """Every row that holds something, with its number in the file. At most the header and one row over the limit."""
    kind = filename.lower().rsplit(".", 1)[-1]
    if kind not in {"xlsx", "xlsm", "csv"}:
        raise file_error("INVALID_TYPE", "Upload an Excel (.xlsx) or CSV file.")
    if len(file_bytes) > MAX_BYTES:
        raise file_error("TOO_LARGE", "File is too large (max 5 MB).")
    rows: list[tuple[int, tuple[object, ...]]] = []
    for number, row in enumerate(_csv_rows(file_bytes) if kind == "csv" else _excel_rows(file_bytes), start=1):
        if row and not all(is_blank(cell) for cell in row):
            rows.append((number, row))
        # A few titles may stand above the column names.
        if len(rows) > MAX_ROWS + HEADER_SEARCH_ROWS:
            break
    if not rows:
        raise file_error("EMPTY", "The file is empty.")
    return rows
