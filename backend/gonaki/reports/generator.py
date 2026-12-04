import json
from datetime import datetime, timezone
from typing import Literal

import anthropic
from pydantic import BaseModel
from pydantic import Field as PydanticField
from sqlalchemy import text
from sqlalchemy.orm import Session

from gonaki.db.models import Report, Scan

SYSTEM_PROMPT = """You write field health reports for Gonaki, an app that shows farm owners in northern Nigeria \
how their fields look from space. Many owners live away from the farm and act through a caretaker.

You receive one scan as JSON: the crop, season and growth stage, a Sentinel-2 vegetation health (NDVI) summary of the \
field, the change since the previous scan, the regional pest and disease calendar for this crop and month, and any \
outbreak alerts nearby. Write one report in English and the same report in Hausa.

How to read the data:
- Health classes compare each part of the field with what this crop usually looks like at this week of the season \
and with the field's own strongest parts. "stressed_patch" and "weakened_patch" say where problems sit and how big \
they are, in hectares and by compass direction ("spread" means scattered across the field).
- If "expected_decline" is true the crop is ripening or harvested, so falling NDVI is normal. Say so plainly and do \
not present it as a problem unless one part of the field is far behind the rest.
- "out_of_season" means the field is before planting or after harvest.
- NDVI cannot see insects or diseases. It shows that plants are less green or thinner than expected. Causes are \
always likely, never certain.

How to write:
- Plain words a farmer uses. No jargon like NDVI or reflectance. Short sentences.
- Lead with what changed and where, then what to check on the ground this week, starting with the most likely cause.
- Use the regional calendar and nearby outbreak alerts to rank causes. Also consider water (irrigation or rain), \
nutrients and weeds.
- Never state a certain diagnosis and never tell the owner to spray a named chemical. Advise checking on the ground \
and asking an agro-dealer or extension worker before spraying or spending.
- Hausa: natural everyday Hausa as spoken in Kano and Kaduna, with common crop and pest names.
- severity: "ok" when the field is healthy or the change is expected, "watch" for small or uncertain problems, \
"urgent" when a sizeable part weakened sharply.
- share_text: two or three sentences the owner can forward to the caretaker on WhatsApp."""


class Cause(BaseModel):
    name: str
    likelihood: Literal["high", "medium", "low"]
    why: str


class LanguageReport(BaseModel):
    tag: str = PydanticField(description="Two to four words, for example 'Urgent · west edge'")
    headline: str
    body: str = PydanticField(description="Three to five short sentences")
    causes: list[Cause] = PydanticField(description="Up to three, most likely first; empty when nothing is wrong")
    checks: list[str] = PydanticField(description="Up to three things to look for on the ground")
    area_note: str | None = PydanticField(description="One line on regional pest or outbreak activity, if any")
    safety: str
    share_text: str


class FieldReport(BaseModel):
    severity: Literal["ok", "watch", "urgent"]
    en: LanguageReport
    ha: LanguageReport


class ReportContext:
    """Collects everything the report model needs about one scan."""

    def __init__(self, session: Session):
        self.session = session

    def build(self, scan: Scan) -> dict:
        field = scan.field
        acquired = scan.acquired_at or datetime.now(timezone.utc)
        previous = self.session.get(Scan, scan.previous_scan_id) if scan.previous_scan_id else None

        return {
            "field": {
                "name": field.name,
                "crop": field.crop,
                "season": field.season,
                "hectares": round(field.hectares, 2),
                "planted_on": field.planted_on.isoformat() if field.planted_on else "unknown, typical date assumed",
            },
            "scan_date": acquired.date().isoformat(),
            "growth": scan.growth,
            "health": scan.summary,
            "previous_scan": {"date": (previous.acquired_at or previous.created_at).date().isoformat(), "health": previous.summary}
            if previous else None,
            "regional_calendar": self._pests(field.crop, acquired.month),
            "nearby_outbreaks": self._outbreaks(field.id),
        }

    def _pests(self, crop: str, month: int) -> list[dict]:
        rows = self.session.execute(
            text(
                "SELECT name, name_ha, kind, signs, checks FROM pest_calendar "
                "WHERE active AND crop = :crop AND :month = ANY(months) ORDER BY id LIMIT 10"
            ),
            {"crop": crop, "month": month},
        ).mappings()
        return [dict(r) for r in rows]

    def _outbreaks(self, field_id: int) -> list[dict]:
        rows = self.session.execute(
            text(
                "SELECT a.summary, a.created_at::date AS since, p.name AS likely_pest "
                "FROM outbreak_alert_fields af JOIN outbreak_alerts a ON a.id = af.alert_id "
                "LEFT JOIN pest_calendar p ON p.id = a.likely_pest_id "
                "WHERE af.field_id = :field_id AND a.created_at > now() - interval '14 days' "
                "ORDER BY a.created_at DESC LIMIT 3"
            ),
            {"field_id": field_id},
        ).mappings()
        return [{**r, "since": r["since"].isoformat()} for r in rows]


class ReportGenerator:
    """Writes the bilingual AI report for a finished scan with Claude."""

    def __init__(self, session: Session, client: anthropic.Anthropic, model: str):
        self.session = session
        self.client = client
        self.model = model
        self.context = ReportContext(session)

    def generate(self, scan: Scan) -> Report:
        report = scan.report or Report(scan_id=scan.id, status="pending")
        self.session.add(report)

        if scan.status != "done":
            report.status, report.error = "failed", f"Scan is {scan.status}"
            return report

        parsed = self._ask(self.context.build(scan))
        report.status = "done"
        report.severity = parsed.severity
        report.content = parsed.model_dump()
        report.model = self.model
        report.error = None

        return report

    def _ask(self, context: dict) -> FieldReport:
        response = self.client.beta.messages.parse(
            model=self.model,
            max_tokens=16000,
            system=SYSTEM_PROMPT,
            thinking={"type": "adaptive"},
            output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": json.dumps(context, default=str)}],
            output_format=FieldReport,
        )

        if response.stop_reason == "refusal" or response.parsed_output is None:
            raise RuntimeError(f"Report model returned no report (stop reason {response.stop_reason})")
        return response.parsed_output
