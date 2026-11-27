import asyncio
import os
from abc import ABC, abstractmethod
from pathlib import Path

from app.schemas import (
    ExtractedField,
    ExtractedLineItem,
    RawExtractionPayload,
)

SCHEMA_PATH = Path(__file__).parent / "schema.json"
INVOICE_JSON_SCHEMA = SCHEMA_PATH.read_text(encoding="utf-8")


class ExtractionError(Exception):
    """Raised when an extractor fails after retries or returns unparseable output."""


class BaseExtractor(ABC):
    @abstractmethod
    async def extract(self, image_path: str) -> RawExtractionPayload:
        """Extract typed invoice fields with confidence and null probabilities."""
        raise NotImplementedError


class MockExtractor(BaseExtractor):
    """
    Deterministic offline extractor for local development and demos.
    Triggers routing paths based on filename substrings:
      - '*low_conf*'  -> Triggers confidence rule (< 0.85 on vendor/total)
      - '*math_err*'  -> High confidence, but subtotal + tax != total (> 0.05 diff)
      - default       -> Clean high-confidence receipt (passes auto-approval)
    """

    async def extract(self, image_path: str) -> RawExtractionPayload:
        await asyncio.sleep(0.6)
        filename = Path(image_path).name.lower()

        if "low_conf" in filename:
            return RawExtractionPayload(
                vendor=ExtractedField(value="Bistro ? Café", confidence=0.61, null_prob=0.12),
                date=ExtractedField(value="2026-11-20", confidence=0.92, null_prob=0.02),
                subtotal=ExtractedField(value=42.00, confidence=0.89, null_prob=0.03),
                tax=ExtractedField(value=3.36, confidence=0.88, null_prob=0.04),
                total=ExtractedField(value=45.36, confidence=0.74, null_prob=0.18),
                line_items=[
                    ExtractedLineItem(
                        description=ExtractedField(value="Lunch Combo", confidence=0.85, null_prob=0.02),
                        quantity=ExtractedField(value=2.0, confidence=0.95, null_prob=0.01),
                        unit_price=ExtractedField(value=21.00, confidence=0.90, null_prob=0.02),
                        amount=ExtractedField(value=42.00, confidence=0.91, null_prob=0.01),
                    )
                ],
            )

        if "math_err" in filename:
            return RawExtractionPayload(
                vendor=ExtractedField(value="Apex Hardware Supply", confidence=0.97, null_prob=0.01),
                date=ExtractedField(value="2026-11-22", confidence=0.96, null_prob=0.01),
                subtotal=ExtractedField(value=100.00, confidence=0.95, null_prob=0.01),
                tax=ExtractedField(value=8.50, confidence=0.94, null_prob=0.01),
                total=ExtractedField(value=115.00, confidence=0.96, null_prob=0.01),
                line_items=[
                    ExtractedLineItem(
                        description=ExtractedField(value="Industrial Drill Bit Set", confidence=0.93, null_prob=0.01),
                        quantity=ExtractedField(value=1.0, confidence=0.98, null_prob=0.01),
                        unit_price=ExtractedField(value=100.00, confidence=0.95, null_prob=0.01),
                        amount=ExtractedField(value=100.00, confidence=0.95, null_prob=0.01),
                    )
                ],
            )

        return RawExtractionPayload(
            vendor=ExtractedField(value="Blue Bottle Coffee", confidence=0.98, null_prob=0.00),
            date=ExtractedField(value="2026-11-25", confidence=0.96, null_prob=0.01),
            subtotal=ExtractedField(value=18.50, confidence=0.95, null_prob=0.01),
            tax=ExtractedField(value=1.67, confidence=0.93, null_prob=0.02),
            total=ExtractedField(value=20.17, confidence=0.99, null_prob=0.00),
            line_items=[
                ExtractedLineItem(
                    description=ExtractedField(value="Single Origin Beans 12oz", confidence=0.94, null_prob=0.01),
                    quantity=ExtractedField(value=1.0, confidence=0.99, null_prob=0.00),
                    unit_price=ExtractedField(value=18.50, confidence=0.96, null_prob=0.01),
                    amount=ExtractedField(value=18.50, confidence=0.96, null_prob=0.01),
                )
            ],
        )


def get_extractor_mode() -> str:
    return os.getenv("EXTRACTOR_MODE", "mock").lower().strip()


def get_extractor() -> BaseExtractor:
    mode = get_extractor_mode()
    if mode == "mock":
        return MockExtractor()
    if mode == "clairic":
        from app.clairic_adapter import ClairicExtractor

        return ClairicExtractor()
    raise ValueError(f"Unsupported EXTRACTOR_MODE: {mode}")
