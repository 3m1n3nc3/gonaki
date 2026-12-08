import json
from abc import ABC, abstractmethod
from typing import NoReturn

import anthropic
import httpx
from pydantic import BaseModel, ValidationError

from gonaki.config import Settings


class ReportProviderError(RuntimeError):
    """The report model could not write a report; the job may retry."""


class ReportQuotaExhausted(ReportProviderError):
    """The provider's usage allowance is spent, so retrying before it resets is pointless."""


class ReportProvider(ABC):
    """A language model that turns one scan's context into a structured report."""

    def __init__(self, model: str):
        self.model = model

    @abstractmethod
    def write(self, system: str, context: dict, output: type[BaseModel]) -> BaseModel:
        """Returns the model's answer parsed as `output`."""

    @classmethod
    def from_settings(cls, settings: Settings) -> "ReportProvider | None":
        """The provider REPORT_PROVIDER names, or None when it is unknown or its credentials are missing."""
        provider = settings.report_provider.strip().lower()

        if provider == "workers_ai":
            if not (settings.cloudflare_account_id and settings.cloudflare_api_token):
                return None

            return WorkersAIReportProvider(settings.cloudflare_account_id, settings.cloudflare_api_token, settings.workers_ai_model)

        if provider != "anthropic" or not settings.anthropic_api_key:
            return None

        return AnthropicReportProvider(anthropic.Anthropic(api_key=settings.anthropic_api_key, max_retries=3), settings.report_model)


class AnthropicReportProvider(ReportProvider):
    """Writes reports with Claude through structured outputs."""

    def __init__(self, client: anthropic.Anthropic, model: str):
        super().__init__(model)
        self.client = client

    def write(self, system: str, context: dict, output: type[BaseModel]) -> BaseModel:
        response = self.client.beta.messages.parse(
            model=self.model,
            max_tokens=16000,
            system=system,
            thinking={"type": "adaptive"},
            output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": json.dumps(context, default=str)}],
            output_format=output,
        )

        if response.stop_reason == "refusal" or response.parsed_output is None:
            raise ReportProviderError(f"Report model returned no report (stop reason {response.stop_reason})")

        return response.parsed_output


class WorkersAIReportProvider(ReportProvider):
    """Writes reports with a Cloudflare Workers AI text model through its REST API and JSON mode."""

    API_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{model}"
    QUOTA_ERROR_CODE = 3036
    MAX_TOKENS = 8192

    def __init__(self, account_id: str, api_token: str, model: str, http: httpx.Client | None = None):
        super().__init__(model)
        self.url = self.API_URL.format(account_id=account_id, model=model)
        self.headers = {"Authorization": f"Bearer {api_token}"}
        self.http = http or httpx.Client(timeout=120)

    def write(self, system: str, context: dict, output: type[BaseModel]) -> BaseModel:
        try:
            response = self.http.post(self.url, json=self._request(system, context, output), headers=self.headers)
        except httpx.HTTPError as exc:
            raise ReportProviderError(f"Workers AI could not be reached: {exc}") from exc

        body = self._json(response)

        if response.status_code >= 400 or not body.get("success", False):
            self._raise(response.status_code, body)

        answer = (body.get("result") or {}).get("response")

        try:
            return output.model_validate_json(answer) if isinstance(answer, str) else output.model_validate(answer)
        except ValidationError as exc:
            raise ReportProviderError(f"Workers AI returned a report that does not match the schema: {exc.error_count()} errors") from exc

    def _request(self, system: str, context: dict, output: type[BaseModel]) -> dict:
        return {
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": json.dumps(context, default=str)},
            ],
            "max_tokens": self.MAX_TOKENS,
            "response_format": {"type": "json_schema", "json_schema": JsonSchema(output).inlined()},
        }

    @staticmethod
    def _json(response: httpx.Response) -> dict:
        try:
            body = response.json()
        except ValueError:
            return {"errors": [{"message": response.text[:300]}]}

        return body if isinstance(body, dict) else {}

    def _raise(self, status: int, body: dict) -> NoReturn:
        errors = body.get("errors") or []
        message = "; ".join(str(e.get("message", e)) for e in errors if isinstance(e, dict)) or f"HTTP {status}"

        if any(isinstance(e, dict) and e.get("code") == self.QUOTA_ERROR_CODE for e in errors) or "daily free allocation" in message:
            raise ReportQuotaExhausted(
                "The Workers AI free allowance of 10,000 Neurons for today is used up. "
                "Reports work again after it resets at 00:00 UTC."
            )
        raise ReportProviderError(f"Workers AI error ({status}): {message}")


class JsonSchema:
    """A Pydantic model's JSON schema with every $ref replaced by its definition, for models that ignore $defs."""

    def __init__(self, model: type[BaseModel]):
        self.schema = model.model_json_schema()
        self.defs = self.schema.pop("$defs", {})

    def inlined(self) -> dict:
        return self._resolve(self.schema)

    def _resolve(self, node):
        if isinstance(node, list):
            return [self._resolve(item) for item in node]
        if not isinstance(node, dict):
            return node

        if "$ref" in node:
            siblings = {key: value for key, value in node.items() if key != "$ref"}
            return {**self._resolve(self.defs[node["$ref"].rsplit("/", 1)[-1]]), **self._resolve(siblings)}

        return {key: self._resolve(value) for key, value in node.items()}
