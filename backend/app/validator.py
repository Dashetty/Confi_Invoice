from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.schemas import (
    CleanInvoiceData,
    CleanLineItem,
    ExtractedField,
    InvoiceStatus,
    RawExtractionPayload,
)

CONFIDENCE_THRESHOLD = 0.85
NULL_PROB_THRESHOLD = 0.20
MATH_TOLERANCE = Decimal("0.05")
FLAG_ORDER = ("vendor", "date", "total", "math_mismatch")
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


@dataclass(frozen=True)
class ValidationResult:
    status: InvoiceStatus
    clean_data: CleanInvoiceData
    min_confidence: float
    flagged_fields: list[str]


def _is_blank(value: object) -> bool:
    return isinstance(value, str) and not value.strip()


def _is_valid_date(value: object) -> bool:
    if not isinstance(value, str) or not DATE_PATTERN.fullmatch(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _fails_confidence(field: ExtractedField) -> bool:
    return (
        field.confidence < CONFIDENCE_THRESHOLD
        or field.null_prob > NULL_PROB_THRESHOLD
    )


def _math_mismatches(raw: RawExtractionPayload) -> bool:
    values = (raw.subtotal.value, raw.tax.value, raw.total.value)
    if any(value is None for value in values):
        return False

    subtotal = Decimal(str(values[0]))
    tax = Decimal(str(values[1]))
    total = Decimal(str(values[2]))
    return abs(subtotal + tax - total) > MATH_TOLERANCE


def raw_to_clean(raw: RawExtractionPayload) -> CleanInvoiceData:
    """Unwrap every scored field while preserving null values."""
    return CleanInvoiceData(
        vendor=raw.vendor.value,
        date=raw.date.value,
        subtotal=raw.subtotal.value,
        tax=raw.tax.value,
        total=raw.total.value,
        line_items=[
            CleanLineItem(
                description=item.description.value,
                quantity=item.quantity.value,
                unit_price=item.unit_price.value,
                amount=item.amount.value,
            )
            for item in raw.line_items
        ],
    )


def validate_extraction(raw: RawExtractionPayload) -> ValidationResult:
    """Apply all routing rules and produce the raw-derived `final_data`."""
    flags: set[str] = set()

    required = {
        "vendor": raw.vendor,
        "date": raw.date,
        "total": raw.total,
    }
    for name, field in required.items():
        if field.value is None or _is_blank(field.value):
            flags.add(name)
        if _fails_confidence(field):
            flags.add(name)

    if raw.date.value is not None and not _is_valid_date(raw.date.value):
        flags.add("date")

    if _math_mismatches(raw):
        flags.add("math_mismatch")

    flagged_fields = [name for name in FLAG_ORDER if name in flags]
    status = (
        InvoiceStatus.NEEDS_REVIEW if flagged_fields else InvoiceStatus.AUTO_APPROVED
    )

    return ValidationResult(
        status=status,
        clean_data=raw_to_clean(raw),
        min_confidence=min(
            raw.vendor.confidence,
            raw.date.confidence,
            raw.subtotal.confidence,
            raw.tax.confidence,
            raw.total.confidence,
        ),
        flagged_fields=flagged_fields,
    )
