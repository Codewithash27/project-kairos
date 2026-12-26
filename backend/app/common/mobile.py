"""Shared mobile-number cleanup. Stored value is digits only, 10 or 12 long."""

import re


def normalize_lead_mobile(value: str | None) -> str | None:
    """One stored form per number, so the same person is always found again.

    +91 98765-43210, 09876543210 and 919876543210 all become 9876543210. Another
    country's 12-digit number is kept as it is.
    """
    digits = re.sub(r"\D+", "", value or "")
    if not digits:
        return None
    if (len(digits) == 12 and digits.startswith("91")) or (len(digits) == 11 and digits.startswith("0")):
        digits = digits[-10:]
    if len(digits) not in (10, 12):
        raise ValueError("Mobile number must be 10 or 12 digits.")
    return digits


def normalize_mobile(value: str | None) -> str | None:
    if value is None:
        return None
    digits = re.sub(r"\D+", "", value.strip())
    if not digits:
        return None
    if len(digits) not in (10, 12):
        raise ValueError("Mobile number must be 10 or 12 digits.")
    return digits
