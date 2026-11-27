from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Iterator
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Enum,
    Float,
    Integer,
    String,
    create_engine,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from app.schemas import InvoiceStatus

DEFAULT_DATABASE_URL = (
    "postgresql+psycopg://postgres:postgres@localhost:5432/invoices"
)
DATABASE_URL = os.getenv("DATABASE_URL", DEFAULT_DATABASE_URL)

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
)
Base = declarative_base()

# PostgreSQL uses JSONB in production; the SQLite variant keeps tests portable.
InvoiceJSON = JSONB().with_variant(JSON(), "sqlite")


class Invoice(Base):
    __tablename__ = "invoices"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    image_path = Column(String, nullable=False)
    status = Column(
        Enum(InvoiceStatus, name="invoice_status"),
        nullable=False,
        default=InvoiceStatus.PROCESSING,
    )
    raw_extraction = Column(InvoiceJSON, nullable=True)
    final_data = Column(InvoiceJSON, nullable=True)
    min_confidence = Column(Float, nullable=True)
    flagged_fields = Column(InvoiceJSON, nullable=False, default=list)
    was_edited = Column(Boolean, nullable=False, default=False)
    processing_ms = Column(Integer, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
