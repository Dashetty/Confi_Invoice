from __future__ import annotations

import pytest

from app.schemas import (
    CleanLineItem,
    ExtractedField,
    ExtractedLineItem,
    InvoiceStatus,
    RawExtractionPayload,
)
from app.validator import validate_extraction


def field(value, confidence: float = 0.99, null_prob: float = 0.0):
    return ExtractedField(value=value, confidence=confidence, null_prob=null_prob)


def line_item(confidence: float = 0.99, quantity=1.0):
    return ExtractedLineItem(
        description=field("Single Origin Beans 12oz", confidence),
        quantity=field(quantity, confidence),
        unit_price=field(18.50, confidence),
        amount=field(18.50, confidence),
    )


def base_raw() -> RawExtractionPayload:
    return RawExtractionPayload(
        vendor=field("Blue Bottle Coffee", 0.98),
        date=field("2026-11-25", 0.96),
        subtotal=field(18.50, 0.95),
        tax=field(1.67, 0.93),
        total=field(20.17, 0.99),
        line_items=[line_item()],
    )


def test_clean_high_confidence_receipt_is_auto_approved():
    result = validate_extraction(base_raw())

    assert result.status is InvoiceStatus.AUTO_APPROVED
    assert result.flagged_fields == []
    assert result.min_confidence == pytest.approx(0.93)
    assert result.clean_data.vendor == "Blue Bottle Coffee"
    assert result.clean_data.line_items[0] == CleanLineItem(
        description="Single Origin Beans 12oz",
        quantity=1.0,
        unit_price=18.50,
        amount=18.50,
    )


@pytest.mark.parametrize(
    ("confidence", "null_prob", "flagged"),
    [
        (0.85, 0.20, False),
        (0.84, 0.20, True),
        (0.99, 0.20, False),
        (0.99, 0.21, True),
    ],
)
def test_confidence_and_null_probability_thresholds(
    confidence: float, null_prob: float, flagged: bool
):
    raw = base_raw()
    raw.vendor = field("Blue Bottle Coffee", confidence, null_prob)

    result = validate_extraction(raw)

    assert ("vendor" in result.flagged_fields) is flagged
    assert (result.status is InvoiceStatus.NEEDS_REVIEW) is flagged


@pytest.mark.parametrize(
    ("vendor", "flagged"),
    [
        (None, True),
        ("", True),
        ("   ", True),
        ("Blue Bottle Coffee", False),
    ],
)
def test_null_or_blank_vendor_is_flagged(vendor, flagged: bool):
    raw = base_raw()
    raw.vendor = field(vendor, 0.99, 0.0)

    result = validate_extraction(raw)

    assert ("vendor" in result.flagged_fields) is flagged


@pytest.mark.parametrize(
    ("date", "flagged"),
    [
        (None, True),
        ("", True),
        ("   ", True),
        ("2026-1-2", True),
        ("2026-02-30", True),
        ("not-a-date", True),
        ("2026-11-25T00:00:00", True),
        ("2026-02-28", False),
    ],
)
def test_date_null_blank_and_format_validation(date, flagged: bool):
    raw = base_raw()
    raw.date = field(date, 0.99, 0.0)

    result = validate_extraction(raw)

    assert ("date" in result.flagged_fields) is flagged


def test_null_total_is_flagged_even_with_high_scores():
    raw = base_raw()
    raw.total = field(None, 0.99, 0.0)

    result = validate_extraction(raw)

    assert result.flagged_fields == ["total"]
    assert result.status is InvoiceStatus.NEEDS_REVIEW


@pytest.mark.parametrize(
    ("total", "flagged"),
    [
        (10.05, False),
        (10.10, False),
        (10.11, True),
        (9.90, True),
        (0.30, False),
    ],
)
def test_math_tolerance_boundary(total: float, flagged: bool):
    raw = base_raw()
    raw.subtotal = field(10.00 if total != 0.30 else 0.10)
    raw.tax = field(0.05 if total != 0.30 else 0.20)
    raw.total = field(total)

    result = validate_extraction(raw)

    assert ("math_mismatch" in result.flagged_fields) is flagged


def test_math_validation_is_skipped_when_an_operand_is_null():
    raw = base_raw()
    raw.subtotal = field(None)
    raw.tax = field(None)

    result = validate_extraction(raw)

    assert result.flagged_fields == []
    assert result.status is InvoiceStatus.AUTO_APPROVED


def test_all_failures_accumulate_in_deterministic_order():
    raw = base_raw()
    raw.vendor = field(None, 0.10, 0.90)
    raw.date = field("bad-date", 0.10, 0.90)
    raw.subtotal = field(10.00)
    raw.tax = field(1.00)
    raw.total = field(100.00, 0.10, 0.90)

    result = validate_extraction(raw)

    assert result.flagged_fields == ["vendor", "date", "total", "math_mismatch"]
    assert result.status is InvoiceStatus.NEEDS_REVIEW


def test_min_confidence_ignores_line_items():
    raw = base_raw()
    raw.line_items = [line_item(confidence=0.01)]

    result = validate_extraction(raw)

    assert result.min_confidence == pytest.approx(0.93)
    assert "line_items" not in result.flagged_fields
    assert result.status is InvoiceStatus.AUTO_APPROVED


def test_clean_data_preserves_null_line_item_quantity():
    raw = base_raw()
    raw.line_items = [line_item(quantity=None)]

    result = validate_extraction(raw)

    assert result.clean_data.line_items[0].quantity is None
