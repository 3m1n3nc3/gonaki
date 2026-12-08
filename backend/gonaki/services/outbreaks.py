from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

RADIUS_KM = 15.0
LOOKBACK_DAYS = 7
MIN_WEAKENED_FIELDS = 3
MIN_WEAKENED_SHARE = 0.25
MAX_SEEDS_PER_RUN = 200

RECENT_WEAKENED = """
WITH latest AS (
    SELECT DISTINCT ON (s.field_id) s.field_id, s.summary, s.growth, s.completed_at
    FROM scans s
    WHERE s.status = 'done' AND s.completed_at > now() - make_interval(days => :days)
    ORDER BY s.field_id, s.acquired_at DESC, s.id DESC
)
SELECT f.id AS field_id, l.completed_at
FROM latest l JOIN fields f ON f.id = l.field_id
WHERE (l.summary->>'weakened_ha')::float >= 0.1 * GREATEST((l.summary->>'field_ha')::float, 0.01)
  AND NOT COALESCE((l.growth->>'expected_decline')::boolean, false)
"""

FIND_CLUSTERS = f"""
WITH weakened AS ({RECENT_WEAKENED}),
seeds AS (
    SELECT f.id, f.crop, f.boundary FROM fields f JOIN weakened w ON w.field_id = f.id
    ORDER BY w.completed_at DESC, f.id LIMIT :max_seeds
),
clusters AS (
    SELECT s.id AS seed_id, s.crop, ST_Centroid(s.boundary) AS centre,
           count(n.id) AS fields_total,
           count(n.id) FILTER (WHERE n.id IN (SELECT field_id FROM weakened)) AS fields_weakened
    FROM seeds s
    JOIN fields n ON n.crop = s.crop AND ST_DWithin(n.boundary::geography, s.boundary::geography, :radius_m)
    GROUP BY s.id, s.crop, s.boundary
)
SELECT c.seed_id, c.crop, ST_X(c.centre) AS lon, ST_Y(c.centre) AS lat, c.fields_total, c.fields_weakened
FROM clusters c
WHERE c.fields_weakened >= :min_fields AND c.fields_weakened >= :min_share * c.fields_total
ORDER BY c.fields_weakened DESC
"""

LIKELY_PEST = """
SELECT id, name FROM pest_calendar
WHERE active AND crop = :crop AND EXTRACT(MONTH FROM now())::int = ANY(months)
ORDER BY CASE kind WHEN 'pest' THEN 0 WHEN 'disease' THEN 1 ELSE 2 END, id
LIMIT 1
"""

CREATE_ALERT = """
INSERT INTO outbreak_alerts (crop, centre, radius_km, fields_weakened, fields_total, likely_pest_id, summary)
VALUES (:crop, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), :radius_km, :fields_weakened, :fields_total, :pest_id, :summary)
RETURNING id
"""

LINK_FIELDS = f"""
WITH weakened AS ({RECENT_WEAKENED})
INSERT INTO outbreak_alert_fields (alert_id, field_id, weakened)
SELECT :alert_id, f.id, f.id IN (SELECT field_id FROM weakened)
FROM fields f
WHERE f.crop = :crop
  AND ST_DWithin(f.boundary::geography, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography, :radius_m)
"""


@dataclass
class OutbreakFound:
    alert_id: int
    crop: str
    fields_weakened: int
    fields_total: int
    pest: str | None


class OutbreakDetector:
    """Raises an alert when several nearby fields of the same crop weaken in the same week."""

    def __init__(self, session: Session):
        self.session = session

    def run(self) -> list[OutbreakFound]:
        found: list[OutbreakFound] = []
        params = {"days": LOOKBACK_DAYS, "radius_m": RADIUS_KM * 1000, "min_fields": MIN_WEAKENED_FIELDS,
                  "min_share": MIN_WEAKENED_SHARE, "max_seeds": MAX_SEEDS_PER_RUN}

        for cluster in self.session.execute(text(FIND_CLUSTERS), params).mappings().all():
            if self._already_alerted(cluster):
                continue
            found.append(self._alert(cluster))

        return found

    def _already_alerted(self, cluster) -> bool:
        """True when an alert for this crop already covers this spot this week, including one raised earlier in this run."""
        return bool(
            self.session.execute(
                text(
                    "SELECT 1 FROM outbreak_alerts WHERE crop = :crop AND created_at > now() - make_interval(days => :days) "
                    "AND ST_DWithin(centre::geography, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography, :radius_m)"
                ),
                {"crop": cluster["crop"], "lon": cluster["lon"], "lat": cluster["lat"], "days": LOOKBACK_DAYS,
                 "radius_m": RADIUS_KM * 1000},
            ).first()
        )

    def _alert(self, cluster) -> OutbreakFound:
        pest = self.session.execute(text(LIKELY_PEST), {"crop": cluster["crop"]}).mappings().first()
        summary = (
            f"{cluster['fields_weakened']} of {cluster['fields_total']} {cluster['crop']} fields within {RADIUS_KM:.0f} km "
            f"got weaker in the last {LOOKBACK_DAYS} days."
        )

        alert_id = self.session.execute(
            text(CREATE_ALERT),
            {"crop": cluster["crop"], "lon": cluster["lon"], "lat": cluster["lat"], "radius_km": RADIUS_KM,
             "fields_weakened": cluster["fields_weakened"], "fields_total": cluster["fields_total"],
             "pest_id": pest["id"] if pest else None, "summary": summary},
        ).scalar_one()

        self.session.execute(
            text(LINK_FIELDS),
            {"alert_id": alert_id, "crop": cluster["crop"], "lon": cluster["lon"], "lat": cluster["lat"],
             "radius_m": RADIUS_KM * 1000, "days": LOOKBACK_DAYS},
        )

        return OutbreakFound(alert_id, cluster["crop"], cluster["fields_weakened"], cluster["fields_total"],
                             pest["name"] if pest else None)
