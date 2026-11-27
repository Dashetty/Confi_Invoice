from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import main


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    session_factory = sessionmaker(
        bind=engine, autoflush=False, expire_on_commit=False
    )
    monkeypatch.setattr(main, "engine", engine)
    monkeypatch.setattr(main, "SessionLocal", session_factory)
    monkeypatch.setattr(main, "UPLOAD_DIR", tmp_path)
    monkeypatch.delenv("EXTRACTOR_MODE", raising=False)

    with TestClient(main.app) as test_client:
        yield test_client

    engine.dispose()


def upload(
    client: TestClient,
    filename: str = "receipt.png",
    content: bytes = b"fake image bytes",
    content_type: str = "image/png",
):
    return client.post(
        "/api/invoices/upload",
        files={"file": (filename, content, content_type)},
    )


def wait_for_terminal(client: TestClient, invoice_id: str) -> dict:
    for _ in range(50):
        response = client.get(f"/api/invoices/{invoice_id}")
        assert response.status_code == 200
        body = response.json()
        if body["status"] != "PROCESSING":
            return body
        time.sleep(0.05)
    pytest.fail("invoice never left PROCESSING")


def test_upload_auto_approves_clean_receipt(client: TestClient, tmp_path: Path):
    response = upload(client)

    assert response.status_code == 202
    assert response.json()["status"] == "PROCESSING"
    assert response.json()["image_path"].startswith("/uploads/")

    invoice = wait_for_terminal(client, response.json()["id"])

    assert invoice["status"] == "AUTO_APPROVED"
    assert invoice["flagged_fields"] == []
    assert invoice["min_confidence"] == pytest.approx(0.93)
    assert invoice["was_edited"] is False
    assert isinstance(invoice["processing_ms"], int)
    assert invoice["final_data"]["vendor"] == "Blue Bottle Coffee"
    assert invoice["raw_extraction"]["vendor"]["value"] == "Blue Bottle Coffee"
    stored_name = Path(invoice["image_path"]).name
    assert (tmp_path / stored_name).is_file()


@pytest.mark.parametrize(
    ("filename", "content_type"),
    [
        ("receipt.gif", "image/gif"),
        ("receipt.png", "image/jpeg"),
        ("receipt.jpg", "image/png"),
        ("receipt.txt", "image/png"),
    ],
)
def test_upload_rejects_unsupported_media(
    client: TestClient, filename: str, content_type: str
):
    response = upload(client, filename=filename, content_type=content_type)

    assert response.status_code == 400


def test_upload_rejects_files_larger_than_ten_megabytes(client: TestClient):
    response = upload(client, content=b"x" * (10 * 1024 * 1024 + 1))

    assert response.status_code == 413


def test_low_conf_filename_routes_to_review_and_keeps_trigger(client: TestClient):
    response = upload(client, filename="my low_conf receipt.png")

    assert response.status_code == 202
    stored_name = Path(response.json()["image_path"]).name
    assert "low_conf" in stored_name
    assert " " not in stored_name

    invoice = wait_for_terminal(client, response.json()["id"])

    assert invoice["status"] == "NEEDS_REVIEW"
    assert invoice["flagged_fields"] == ["vendor", "total"]


def test_math_error_filename_routes_to_review(client: TestClient):
    response = upload(client, filename="math_err.jpg", content_type="image/jpeg")
    invoice = wait_for_terminal(client, response.json()["id"])

    assert invoice["status"] == "NEEDS_REVIEW"
    assert invoice["flagged_fields"] == ["math_mismatch"]


def test_health_reports_extractor_mode(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("EXTRACTOR_MODE", "clairic")

    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "extractor_mode": "clairic"}


def test_list_filter_and_get_by_id(client: TestClient):
    clean = wait_for_terminal(client, upload(client, filename="clean.png").json()["id"])
    flagged = wait_for_terminal(
        client, upload(client, filename="low_conf.png").json()["id"]
    )

    all_response = client.get("/api/invoices")
    assert all_response.status_code == 200
    assert len(all_response.json()) == 2

    auto_response = client.get("/api/invoices", params={"status": "AUTO_APPROVED"})
    assert [row["id"] for row in auto_response.json()] == [clean["id"]]

    review_response = client.get("/api/invoices", params={"status": "NEEDS_REVIEW"})
    assert [row["id"] for row in review_response.json()] == [flagged["id"]]

    detail = client.get(f"/api/invoices/{clean['id']}")
    assert detail.status_code == 200
    assert detail.json() == clean


def test_review_without_edits_keeps_was_edited_false(client: TestClient):
    invoice = wait_for_terminal(
        client, upload(client, filename="low_conf.png").json()["id"]
    )

    first = client.post(
        f"/api/invoices/{invoice['id']}/review",
        json={"final_data": invoice["final_data"]},
    )
    assert first.status_code == 200
    assert first.json()["status"] == "APPROVED"
    assert first.json()["was_edited"] is False

    second = client.post(
        f"/api/invoices/{invoice['id']}/review",
        json={"final_data": invoice["final_data"]},
    )
    assert second.status_code == 200
    assert second.json()["was_edited"] is False


def test_review_with_edits_sets_was_edited_true(client: TestClient):
    invoice = wait_for_terminal(
        client, upload(client, filename="low_conf.png").json()["id"]
    )
    edited = dict(invoice["final_data"])
    edited["vendor"] = "Corrected Bistro Café"

    response = client.post(
        f"/api/invoices/{invoice['id']}/review", json={"final_data": edited}
    )

    assert response.status_code == 200
    assert response.json()["status"] == "APPROVED"
    assert response.json()["was_edited"] is True
    assert response.json()["final_data"]["vendor"] == "Corrected Bistro Café"
    assert (
        response.json()["raw_extraction"]["vendor"]["value"] == "Bistro ? Café"
    )


def test_failed_invoice_keeps_file_and_rejects_review(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    monkeypatch.setenv("EXTRACTOR_MODE", "unsupported")
    created = upload(client, filename="receipt.png")
    failed = wait_for_terminal(client, created.json()["id"])

    assert failed["status"] == "FAILED"
    assert isinstance(failed["processing_ms"], int)
    assert (tmp_path / Path(failed["image_path"]).name).is_file()

    response = client.post(
        f"/api/invoices/{failed['id']}/review",
        json={"final_data": failed["final_data"] or {}},
    )
    assert response.status_code == 409


def test_stats_use_current_status_counts(client: TestClient):
    clean = wait_for_terminal(client, upload(client, filename="clean.png").json()["id"])
    flagged = wait_for_terminal(
        client, upload(client, filename="low_conf.png").json()["id"]
    )

    stats = client.get("/api/stats").json()
    assert stats == {
        "total_processed": 2,
        "auto_approved_count": 1,
        "needs_review_count": 1,
        "approved_count": 0,
        "auto_approval_rate": pytest.approx(0.5),
        "field_accuracy_rate": 1.0,
    }

    review = client.post(
        f"/api/invoices/{clean['id']}/review",
        json={"final_data": clean["final_data"]},
    )
    assert review.status_code == 200

    stats = client.get("/api/stats").json()
    assert stats == {
        "total_processed": 2,
        "auto_approved_count": 0,
        "needs_review_count": 1,
        "approved_count": 1,
        "auto_approval_rate": 0.0,
        "field_accuracy_rate": 1.0,
    }

    edited = dict(flagged["final_data"])
    edited["vendor"] = "Corrected Bistro Café"
    review = client.post(
        f"/api/invoices/{flagged['id']}/review", json={"final_data": edited}
    )
    assert review.status_code == 200

    stats = client.get("/api/stats").json()
    assert stats == {
        "total_processed": 2,
        "auto_approved_count": 0,
        "needs_review_count": 0,
        "approved_count": 2,
        "auto_approval_rate": 0.0,
        "field_accuracy_rate": 0.5,
    }
