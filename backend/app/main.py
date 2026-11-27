from __future__ import annotations

import logging
import os
import re
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Iterator, Optional
from uuid import UUID, uuid4

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    HTTPException,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.extractors import get_extractor, get_extractor_mode
from app.models import Base, Invoice, SessionLocal, engine
from app.schemas import (
    DashboardStatsResponse,
    InvoiceResponse,
    InvoiceStatus,
    RawExtractionPayload,
    ReviewSubmitRequest,
)
from app.validator import raw_to_clean, validate_extraction

logger = logging.getLogger(__name__)

UPLOAD_DIR = Path(
    os.getenv("UPLOAD_DIR", Path(__file__).resolve().parent.parent / "uploads")
)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
ALLOWED_MEDIA_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}
REVIEWABLE_STATUSES = {
    InvoiceStatus.NEEDS_REVIEW,
    InvoiceStatus.AUTO_APPROVED,
    InvoiceStatus.APPROVED,
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    yield


def get_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:3000")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


app = FastAPI(title="Confidence-Routed Invoice Pipeline", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def sanitize_filename(filename: str) -> str:
    name = filename.replace("\\", "/").rsplit("/", 1)[-1]
    name = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("._")
    if not name:
        return "upload"

    stem, extension = os.path.splitext(name)
    if len(name) > 120:
        name = stem[: max(1, 120 - len(extension))] + extension
    return name


async def process_invoice(invoice_id: UUID) -> None:
    started = time.perf_counter()
    with SessionLocal() as db:
        invoice = db.get(Invoice, invoice_id)
        if invoice is None:
            logger.error("Invoice %s disappeared before processing", invoice_id)
            return

        try:
            raw = await get_extractor().extract(invoice.image_path)
            result = validate_extraction(raw)

            invoice.raw_extraction = raw.model_dump(mode="json")
            invoice.final_data = result.clean_data.model_dump(mode="json")
            invoice.min_confidence = result.min_confidence
            invoice.flagged_fields = result.flagged_fields
            invoice.status = result.status
        except Exception:
            logger.exception("Extraction failed for invoice %s", invoice_id)
            db.rollback()
            invoice = db.get(Invoice, invoice_id)
            if invoice is not None:
                invoice.status = InvoiceStatus.FAILED
                invoice.raw_extraction = None
                invoice.final_data = None
                invoice.min_confidence = None
                invoice.flagged_fields = []
        finally:
            if invoice is not None:
                invoice.processing_ms = max(
                    0, int(round((time.perf_counter() - started) * 1000))
                )
                try:
                    db.commit()
                except Exception:
                    logger.exception("Could not persist result for invoice %s", invoice_id)
                    db.rollback()


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "extractor_mode": get_extractor_mode()}


@app.post("/api/invoices/upload", status_code=202, response_model=InvoiceResponse)
async def upload_invoice(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> InvoiceResponse:
    original_name = file.filename or "upload"
    extension = Path(original_name.replace("\\", "/")).suffix.lower()
    content_type = (file.content_type or "").lower()
    expected_type = ALLOWED_MEDIA_TYPES.get(extension)

    if expected_type is None or content_type != expected_type:
        raise HTTPException(
            status_code=400,
            detail=(
                "Unsupported file. Upload a JPEG (.jpg/.jpeg) or PNG (.png) image "
                "with a matching content type."
            ),
        )

    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 10 MB.")

    stored_name = f"{uuid4().hex}_{sanitize_filename(original_name)}"
    upload_path = UPLOAD_DIR / stored_name
    upload_path.write_bytes(content)

    invoice = Invoice(
        image_path=f"/uploads/{stored_name}",
        status=InvoiceStatus.PROCESSING,
        flagged_fields=[],
    )
    db.add(invoice)
    db.commit()
    db.refresh(invoice)

    response = InvoiceResponse.model_validate(invoice)
    background_tasks.add_task(process_invoice, invoice.id)
    return response


@app.get("/api/invoices", response_model=list[InvoiceResponse])
def list_invoices(
    status: Optional[InvoiceStatus] = None,
    db: Session = Depends(get_db),
) -> list[InvoiceResponse]:
    query = db.query(Invoice)
    if status is not None:
        query = query.filter(Invoice.status == status)
    invoices = query.order_by(Invoice.created_at.desc(), Invoice.id.desc()).all()
    return [InvoiceResponse.model_validate(invoice) for invoice in invoices]


@app.get("/api/invoices/{invoice_id}", response_model=InvoiceResponse)
def get_invoice(invoice_id: UUID, db: Session = Depends(get_db)) -> InvoiceResponse:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return InvoiceResponse.model_validate(invoice)


@app.post("/api/invoices/{invoice_id}/review", response_model=InvoiceResponse)
def review_invoice(
    invoice_id: UUID,
    payload: ReviewSubmitRequest,
    db: Session = Depends(get_db),
) -> InvoiceResponse:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    if invoice.status not in REVIEWABLE_STATUSES:
        raise HTTPException(
            status_code=409,
            detail=f"Invoices in {invoice.status.value} cannot be reviewed.",
        )

    if not invoice.raw_extraction:
        raise HTTPException(status_code=409, detail="Invoice has no extraction to review.")

    baseline = raw_to_clean(RawExtractionPayload.model_validate(invoice.raw_extraction))
    invoice.final_data = payload.final_data.model_dump(mode="json")
    invoice.was_edited = payload.final_data != baseline
    invoice.status = InvoiceStatus.APPROVED
    db.commit()
    db.refresh(invoice)
    return InvoiceResponse.model_validate(invoice)


@app.get("/api/stats", response_model=DashboardStatsResponse)
def get_stats(db: Session = Depends(get_db)) -> DashboardStatsResponse:
    rows = [
        (
            status if isinstance(status, InvoiceStatus) else InvoiceStatus(status),
            bool(was_edited),
        )
        for status, was_edited in db.query(Invoice.status, Invoice.was_edited).all()
    ]
    statuses = [status for status, _ in rows]

    auto_approved_count = statuses.count(InvoiceStatus.AUTO_APPROVED)
    needs_review_count = statuses.count(InvoiceStatus.NEEDS_REVIEW)
    approved_count = statuses.count(InvoiceStatus.APPROVED)
    total_processed = auto_approved_count + needs_review_count + approved_count

    finalized_unmodified = sum(
        1
        for status, was_edited in rows
        if status in (InvoiceStatus.AUTO_APPROVED, InvoiceStatus.APPROVED)
        and not was_edited
    )
    finalized_count = auto_approved_count + approved_count

    return DashboardStatsResponse(
        total_processed=total_processed,
        auto_approved_count=auto_approved_count,
        needs_review_count=needs_review_count,
        approved_count=approved_count,
        auto_approval_rate=(
            auto_approved_count / total_processed if total_processed else 0.0
        ),
        field_accuracy_rate=(
            finalized_unmodified / finalized_count if finalized_count else 0.0
        ),
    )
