from datetime import datetime
from enum import Enum
from typing import Generic, List, Optional, TypeVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")


class InvoiceStatus(str, Enum):
    PROCESSING = "PROCESSING"
    AUTO_APPROVED = "AUTO_APPROVED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    APPROVED = "APPROVED"
    FAILED = "FAILED"


class ExtractedField(BaseModel, Generic[T]):
    value: Optional[T] = None
    confidence: float = Field(..., ge=0.0, le=1.0, allow_inf_nan=False)
    null_prob: float = Field(..., ge=0.0, le=1.0, allow_inf_nan=False)


class ExtractedLineItem(BaseModel):
    description: ExtractedField[str]
    quantity: ExtractedField[float]
    unit_price: ExtractedField[float]
    amount: ExtractedField[float]


class RawExtractionPayload(BaseModel):
    """Our normalized extraction contract; Phase 2 maps Clairic's `p_null` here."""

    vendor: ExtractedField[str]
    date: ExtractedField[str]
    subtotal: ExtractedField[float]
    tax: ExtractedField[float]
    total: ExtractedField[float]
    line_items: List[ExtractedLineItem] = Field(default_factory=list)


class CleanLineItem(BaseModel):
    description: Optional[str] = None
    quantity: Optional[float] = None
    unit_price: Optional[float] = None
    amount: Optional[float] = None


class CleanInvoiceData(BaseModel):
    """Flat, human-verified representation used in `final_data` and `/ledger`."""

    vendor: Optional[str] = None
    date: Optional[str] = None
    subtotal: Optional[float] = None
    tax: Optional[float] = None
    total: Optional[float] = None
    line_items: List[CleanLineItem] = Field(default_factory=list)


class ReviewSubmitRequest(BaseModel):
    """Payload sent when a user clicks Approve & Save."""

    final_data: CleanInvoiceData


class InvoiceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    image_path: str
    status: InvoiceStatus
    raw_extraction: Optional[RawExtractionPayload] = None
    final_data: Optional[CleanInvoiceData] = None
    min_confidence: Optional[float] = None
    flagged_fields: List[str] = Field(default_factory=list)
    was_edited: bool = False
    processing_ms: Optional[int] = None
    created_at: datetime


class DashboardStatsResponse(BaseModel):
    total_processed: int
    auto_approved_count: int
    needs_review_count: int
    approved_count: int
    auto_approval_rate: float
    field_accuracy_rate: float
