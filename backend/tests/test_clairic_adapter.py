from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest

from app import clairic_adapter
from app.extractors import ExtractionError, get_extractor
from app.schemas import ExtractedField, RawExtractionPayload


def scalar(value, confidence: float, p_null: float) -> dict:
    return {
        "guess": value,
        "value": value,
        "confidence": confidence,
        "p_null": p_null,
    }


def clairic_response(
    *,
    descriptions=None,
    quantities=None,
    unit_prices=None,
    amounts=None,
) -> dict:
    descriptions = ["Beans"] if descriptions is None else descriptions
    quantities = [1.0] if quantities is None else quantities
    unit_prices = [18.50] if unit_prices is None else unit_prices
    amounts = [18.50] if amounts is None else amounts

    return {
        "answers": {
            "vendor": scalar("Blue Bottle Coffee", 0.98, 0.01),
            "date": scalar("2026-11-25", 0.96, 0.02),
            "subtotal": scalar(18.50, 0.95, 0.03),
            "tax": scalar(1.67, 0.93, 0.04),
            "total": scalar(20.17, 0.99, 0.00),
            "line_item_descriptions": {
                "value": descriptions,
                "confidence": 0.94,
            },
            "line_item_quantities": {
                "value": quantities,
                "confidences": [0.99] * len(quantities),
                "confidence": 0.99,
            },
            "line_item_unit_prices": {
                "value": unit_prices,
                "confidences": [0.96] * len(unit_prices),
                "confidence": 0.96,
            },
            "line_item_amounts": {
                "value": amounts,
                "confidences": [0.96] * len(amounts),
                "confidence": 0.96,
            },
        },
        "truncated": False,
        "usage": {"passes": 1},
    }


class FakeClient:
    def __init__(self, response: dict | None = None, error: Exception | None = None):
        self.response = response or clairic_response()
        self.error = error
        self.calls: list[dict] = []

    def predict(self, state, fields_json, image, reference_date, include_quantiles, *, api_name):
        self.calls.append(
            {
                "state": state,
                "fields_json": fields_json,
                "image": image,
                "reference_date": reference_date,
                "include_quantiles": include_quantiles,
                "api_name": api_name,
            }
        )
        if self.error is not None:
            raise self.error
        return ("<html/>", self.response)


def test_maps_p_null_to_null_prob_and_calls_space_api():
    client = FakeClient()
    extractor = clairic_adapter.ClairicExtractor(client=client)

    result = asyncio.run(extractor.extract("/uploads/receipt.png"))

    assert isinstance(result, RawExtractionPayload)
    assert result.vendor == ExtractedField(value="Blue Bottle Coffee", confidence=0.98, null_prob=0.01)
    assert result.date.null_prob == 0.02
    assert result.subtotal.null_prob == 0.03
    assert result.total.null_prob == 0.0
    assert len(client.calls) == 1
    assert client.calls[0]["api_name"] == "/extract"
    assert client.calls[0]["reference_date"] == ""
    assert client.calls[0]["include_quantiles"] is False
    assert "line_item_descriptions" in client.calls[0]["fields_json"]


def test_recombines_uneven_line_item_lists_safely():
    client = FakeClient(
        clairic_response(
            descriptions=["Beans", "Milk", "Bread"],
            quantities=[2.0],
            unit_prices=[10.0, 4.5],
            amounts=[20.0, 9.0, 6.0],
        )
    )
    extractor = clairic_adapter.ClairicExtractor(client=client)

    result = asyncio.run(extractor.extract("/uploads/receipt.png"))

    assert len(result.line_items) == 3
    assert result.line_items[0].description.value == "Beans"
    assert result.line_items[0].quantity.value == 2.0
    assert result.line_items[0].unit_price.value == 10.0
    assert result.line_items[0].amount.value == 20.0

    assert result.line_items[1].description.value == "Milk"
    assert result.line_items[1].quantity.value is None
    assert result.line_items[1].quantity.null_prob == 1.0
    assert result.line_items[1].quantity.confidence == 0.0
    assert result.line_items[1].unit_price.value == 4.5
    assert result.line_items[1].unit_price.confidence == 0.96

    assert result.line_items[2].description.value == "Bread"
    assert result.line_items[2].quantity.value is None
    assert result.line_items[2].unit_price.value is None
    assert result.line_items[2].amount.value == 6.0


def test_hf_token_is_passed_to_client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("HF_TOKEN", "hf_secret")
    calls: list[dict] = []

    class RecordingClient:
        def __init__(self, src, **kwargs):
            calls.append({"src": src, **kwargs})

        def predict(self, *args, **kwargs):
            return ("<html/>", clairic_response())

    monkeypatch.setattr(clairic_adapter, "Client", RecordingClient)

    clairic_adapter.ClairicExtractor()

    assert calls == [{"src": "hugging-apps/clairic", "hf_token": "hf_secret"}]


def test_client_falls_back_to_token_keyword(monkeypatch: pytest.MonkeyPatch):
    calls: list[dict] = []

    class TokenOnlyClient:
        def __init__(self, src, token=None, **kwargs):
            if "hf_token" in kwargs:
                raise TypeError("unexpected keyword argument 'hf_token'")
            calls.append({"src": src, "token": token})

        def predict(self, *args, **kwargs):
            return ("<html/>", clairic_response())

    monkeypatch.setattr(clairic_adapter, "Client", TokenOnlyClient)
    monkeypatch.setenv("HF_TOKEN", "hf_secret")

    clairic_adapter.ClairicExtractor()

    assert calls == [{"src": "hugging-apps/clairic", "token": "hf_secret"}]


def test_retries_and_succeeds_after_transient_failure(
    monkeypatch: pytest.MonkeyPatch,
):
    async def no_sleep(_: float) -> None:
        return None

    monkeypatch.setattr(clairic_adapter.asyncio, "sleep", no_sleep)

    client = FakeClient()
    attempts = {"count": 0}
    original_predict = client.predict

    def flaky_predict(*args, **kwargs):
        attempts["count"] += 1
        if attempts["count"] < 3:
            raise RuntimeError("rate limited")
        return original_predict(*args, **kwargs)

    client.predict = flaky_predict  # type: ignore[method-assign]
    extractor = clairic_adapter.ClairicExtractor(client=client)

    result = asyncio.run(extractor.extract("/uploads/receipt.png"))

    assert result.vendor.value == "Blue Bottle Coffee"
    assert attempts["count"] == 3


def test_timeout_is_retried_then_raises_extraction_error(
    monkeypatch: pytest.MonkeyPatch,
):
    async def no_sleep(_: float) -> None:
        return None

    monkeypatch.setattr(clairic_adapter.asyncio, "sleep", no_sleep)
    monkeypatch.setattr(clairic_adapter, "REQUEST_TIMEOUT", 0.01)

    class SlowClient(FakeClient):
        def predict(self, state, fields_json, image, reference_date, include_quantiles, *, api_name):
            self.calls.append({"image": image, "api_name": api_name})
            time.sleep(0.05)
            return ("<html/>", clairic_response())

    client = SlowClient()
    extractor = clairic_adapter.ClairicExtractor(client=client)

    with pytest.raises(ExtractionError):
        asyncio.run(extractor.extract("/uploads/receipt.png"))

    assert len(client.calls) == 3


def test_get_extractor_wires_clairic_mode(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EXTRACTOR_MODE", "clairic")
    monkeypatch.setattr(
        clairic_adapter,
        "Client",
        lambda src, **kwargs: FakeClient(),
    )

    extractor = get_extractor()

    assert isinstance(extractor, clairic_adapter.ClairicExtractor)


def test_resolves_public_upload_path_to_local_file(monkeypatch: pytest.MonkeyPatch):
    captured: dict[str, str] = {}

    class PathClient(FakeClient):
        def predict(self, state, fields_json, image, reference_date, include_quantiles, *, api_name):
            captured["image"] = image
            return ("<html/>", clairic_response())

    monkeypatch.setattr(clairic_adapter, "UPLOAD_DIR", Path("/tmp/custom-uploads"))
    extractor = clairic_adapter.ClairicExtractor(client=PathClient())

    asyncio.run(extractor.extract("/uploads/my low_conf.png"))

    assert captured["image"] == str(Path("/tmp/custom-uploads/my low_conf.png"))
