from __future__ import annotations

import asyncio
import itertools
import json
import math
import os
from pathlib import Path
from typing import Any

from gradio_client import Client

from app.extractors import BaseExtractor, ExtractionError
from app.schemas import (
    ExtractedField,
    ExtractedLineItem,
    RawExtractionPayload,
)

CLIENT_REPO = "hugging-apps/clairic"
SCHEMA_PATH = Path(__file__).parent / "schema.json"
INVOICE_FIELDS = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
INVOICE_FIELDS_JSON = json.dumps(INVOICE_FIELDS, ensure_ascii=False)
RECEIPT_STATE = "Read the attached receipt."

REQUEST_TIMEOUT = 45.0
MAX_RETRIES = 2
RETRY_BASE_DELAY = 1.0
UPLOAD_DIR = Path(
    os.getenv("UPLOAD_DIR", Path(__file__).resolve().parent.parent / "uploads")
)

MISSING_ITEM = (None, 0.0, 1.0)


def _as_answer(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if value is None:
        return {}
    return {"value": value}


def _as_score(value: Any, default: float) -> float:
    if value is None:
        return default
    try:
        score = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(score):
        return default
    return min(1.0, max(0.0, score))


def _as_number(value: Any) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _map_scalar(answer: Any, *, numeric: bool) -> ExtractedField:
    data = _as_answer(answer)
    value = data.get("value")

    if numeric:
        value = _as_number(value)
    elif value is not None:
        value = str(value)

    null_prob = _as_score(
        data.get("p_null"), default=1.0 if value is None else 0.0
    )
    confidence = _as_score(data.get("confidence"), default=0.0)
    if value is None:
        confidence = 0.0

    return ExtractedField(value=value, confidence=confidence, null_prob=null_prob)


def _map_list(answer: Any, *, numeric: bool) -> list[tuple[Any, float, float]]:
    data = _as_answer(answer)
    values = data.get("value")
    if values is None:
        values = []
    elif not isinstance(values, (list, tuple)):
        values = [values]

    raw_confidences = data.get("confidences") or []
    if not isinstance(raw_confidences, (list, tuple)):
        raw_confidences = [raw_confidences]

    list_confidence = _as_score(data.get("confidence"), default=0.0)
    list_null_prob = _as_score(data.get("p_null"), default=0.0)

    mapped: list[tuple[Any, float, float]] = []
    for index, raw_value in enumerate(values):
        if numeric:
            value = _as_number(raw_value)
        elif raw_value is not None:
            value = str(raw_value)
        else:
            value = None

        confidence = _as_score(
            raw_confidences[index] if index < len(raw_confidences) else None,
            default=list_confidence,
        )
        null_prob = 1.0 if value is None else list_null_prob
        if value is None:
            confidence = 0.0
        mapped.append((value, confidence, null_prob))
    return mapped


def _recombine_line_items(
    answers: dict[str, Any],
) -> list[ExtractedLineItem]:
    descriptions = _map_list(answers.get("line_item_descriptions"), numeric=False)
    quantities = _map_list(answers.get("line_item_quantities"), numeric=True)
    unit_prices = _map_list(answers.get("line_item_unit_prices"), numeric=True)
    amounts = _map_list(answers.get("line_item_amounts"), numeric=True)

    return [
        ExtractedLineItem(
            description=ExtractedField(
                value=description[0],
                confidence=description[1],
                null_prob=description[2],
            ),
            quantity=ExtractedField(
                value=quantity[0],
                confidence=quantity[1],
                null_prob=quantity[2],
            ),
            unit_price=ExtractedField(
                value=unit_price[0],
                confidence=unit_price[1],
                null_prob=unit_price[2],
            ),
            amount=ExtractedField(
                value=amount[0],
                confidence=amount[1],
                null_prob=amount[2],
            ),
        )
        for description, quantity, unit_price, amount in itertools.zip_longest(
            descriptions, quantities, unit_prices, amounts, fillvalue=MISSING_ITEM
        )
    ]


def _unwrap_response(result: Any) -> dict[str, Any]:
    if isinstance(result, (tuple, list)):
        if not result:
            raise ExtractionError("Clairic returned an empty response")
        result = result[-1]
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except json.JSONDecodeError as error:
            raise ExtractionError("Clairic returned invalid JSON") from error
    if not isinstance(result, dict) or not isinstance(result.get("answers"), dict):
        raise ExtractionError("Clairic response is missing `answers`")
    return result


def _resolve_image_path(image_path: str) -> str:
    if image_path.startswith("/uploads/"):
        return str(UPLOAD_DIR / Path(image_path).name)
    candidate = Path(image_path)
    if candidate.is_absolute() or candidate.exists():
        return str(candidate)
    return str(candidate)


class ClairicExtractor(BaseExtractor):
    """Phase 2 extractor backed by the `hugging-apps/clairic` Gradio Space."""

    def __init__(self, client: Any | None = None) -> None:
        self.client = client if client is not None else self._create_client()

    @staticmethod
    def _create_client() -> Any:
        token = os.getenv("HF_TOKEN")
        try:
            return Client(CLIENT_REPO, hf_token=token)
        except TypeError as error:
            if "hf_token" not in str(error):
                raise ExtractionError("Could not create Clairic client") from error
        except Exception as error:
            raise ExtractionError("Could not create Clairic client") from error

        try:
            return Client(CLIENT_REPO, token=token)
        except Exception as error:
            raise ExtractionError("Could not create Clairic client") from error

    def _predict(self, image_path: str) -> Any:
        return self.client.predict(
            RECEIPT_STATE,
            INVOICE_FIELDS_JSON,
            _resolve_image_path(image_path),
            "",
            False,
            api_name="/extract",
        )

    def _map_response(self, result: Any) -> RawExtractionPayload:
        answers = _unwrap_response(result)["answers"]
        return RawExtractionPayload(
            vendor=_map_scalar(answers.get("vendor"), numeric=False),
            date=_map_scalar(answers.get("date"), numeric=False),
            subtotal=_map_scalar(answers.get("subtotal"), numeric=True),
            tax=_map_scalar(answers.get("tax"), numeric=True),
            total=_map_scalar(answers.get("total"), numeric=True),
            line_items=_recombine_line_items(answers),
        )

    async def extract(self, image_path: str) -> RawExtractionPayload:
        last_error: Exception | None = None
        for attempt in range(MAX_RETRIES + 1):
            try:
                result = await asyncio.wait_for(
                    asyncio.to_thread(self._predict, image_path),
                    timeout=REQUEST_TIMEOUT,
                )
                return self._map_response(result)
            except Exception as error:
                last_error = error
                if attempt < MAX_RETRIES:
                    await asyncio.sleep(RETRY_BASE_DELAY * (2**attempt))

        raise ExtractionError(
            f"Clairic extraction failed after {MAX_RETRIES + 1} attempts: {last_error}"
        ) from last_error
