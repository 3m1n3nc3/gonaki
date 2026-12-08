import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest

from gonaki.config import Settings
from gonaki.reports.generator import FieldReport, ReportGenerator
from gonaki.reports.providers import (
    AnthropicReportProvider,
    JsonSchema,
    ReportProvider,
    ReportProviderError,
    ReportQuotaExhausted,
    WorkersAIReportProvider,
)

LANGUAGE = {
    "tag": "Watch · west edge",
    "headline": "West edge is thinner",
    "body": "The west edge is less green than last week.",
    "causes": [{"name": "Water stress", "likelihood": "medium", "why": "No rain this week"}],
    "checks": ["Walk the west edge"],
    "area_note": None,
    "safety": "Ask an extension worker before spraying.",
    "share_text": "Please check the west edge.",
}
REPORT = {"severity": "watch", "en": LANGUAGE, "ha": LANGUAGE}


def workers_ai(handler) -> WorkersAIReportProvider:
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return WorkersAIReportProvider("acct", "token", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", http)


def test_workers_ai_parses_a_json_mode_answer():
    sent = {}

    def handler(request: httpx.Request) -> httpx.Response:
        sent["url"] = str(request.url)
        sent["body"] = json.loads(request.content)
        sent["auth"] = request.headers.get("Authorization")
        return httpx.Response(200, json={"success": True, "result": {"response": REPORT}, "errors": []})

    report = workers_ai(handler).write("system", {"field": "x"}, FieldReport)

    assert report.severity == "watch"
    assert sent["url"].endswith("/accounts/acct/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast")
    assert sent["auth"] == "Bearer token"
    assert sent["body"]["response_format"]["type"] == "json_schema"
    assert "$ref" not in json.dumps(sent["body"]["response_format"]["json_schema"])


def test_workers_ai_accepts_the_answer_as_a_json_string():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"success": True, "result": {"response": json.dumps(REPORT)}})

    assert workers_ai(handler).write("system", {}, FieldReport).en.headline == "West edge is thinner"


def test_workers_ai_reports_a_spent_free_allowance():
    def handler(request: httpx.Request) -> httpx.Response:
        error = {"code": 3036, "message": "You have used up your daily free allocation of 10,000 neurons."}
        return httpx.Response(429, json={"success": False, "errors": [error]})

    with pytest.raises(ReportQuotaExhausted, match="00:00 UTC"):
        workers_ai(handler).write("system", {}, FieldReport)


def test_workers_ai_capacity_errors_stay_retryable():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"success": False, "errors": [{"code": 3040, "message": "Capacity temporarily exceeded"}]})

    with pytest.raises(ReportProviderError) as caught:
        workers_ai(handler).write("system", {}, FieldReport)

    assert not isinstance(caught.value, ReportQuotaExhausted)
    assert "Capacity temporarily exceeded" in str(caught.value)


def test_workers_ai_rejects_an_answer_off_schema():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"success": True, "result": {"response": {"severity": "fine"}}})

    with pytest.raises(ReportProviderError, match="does not match"):
        workers_ai(handler).write("system", {}, FieldReport)


def test_inlined_schema_has_no_refs():
    schema = JsonSchema(FieldReport).inlined()

    assert "$defs" not in schema
    assert schema["properties"]["en"]["properties"]["causes"]["items"]["properties"]["likelihood"]["enum"] == ["high", "medium", "low"]


def test_provider_is_chosen_from_settings():
    workers = ReportProvider.from_settings(Settings(report_provider="workers_ai", cloudflare_account_id="a", cloudflare_api_token="t"))
    claude = ReportProvider.from_settings(Settings(anthropic_api_key="k"))

    assert isinstance(workers, WorkersAIReportProvider) and workers.model == "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    assert isinstance(claude, AnthropicReportProvider) and claude.model == "claude-opus-5-5"
    assert ReportProvider.from_settings(Settings(report_provider="workers_ai", cloudflare_account_id="a")) is None


class SpentProvider(ReportProvider):
    def write(self, system, context, output):
        raise ReportQuotaExhausted("allowance spent")


class EmptyContext:
    def build(self, scan) -> dict:
        return {}


def test_spent_allowance_marks_the_report_failed_without_retrying():
    generator = ReportGenerator(MagicMock(), SpentProvider("@cf/test"))
    generator.context = EmptyContext()

    report = generator.generate(SimpleNamespace(id=1, status="done", report=None))

    assert report.status == "failed" and report.error == "allowance spent"


def test_unknown_provider_is_not_configured():
    assert ReportProvider.from_settings(Settings(report_provider="cloudflare", anthropic_api_key="k")) is None
