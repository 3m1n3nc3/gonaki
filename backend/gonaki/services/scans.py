import io
from dataclasses import dataclass
from datetime import datetime, timezone

import numpy as np
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from gonaki.core.crops import GrowthStatus
from gonaki.core.health import HealthAnalysis, HealthAnalyzer
from gonaki.core.pricing import Price, ScanPricer
from gonaki.core.sentinel import FieldImagery, FieldObservation, Scene, default_since
from gonaki.db.models import Field, Scan
from gonaki.jobs import JobQueue


@dataclass
class ScanQuote:
    """What a scan would cost right now, and which image it would use."""

    field_id: int
    price: Price
    scene: Scene | None
    cloud_fraction: float | None
    skipped: list[Scene]

    @property
    def available(self) -> bool:
        return self.scene is not None


UNFINISHED = ("awaiting_payment", "queued", "processing")


class ScanService:
    """Quotes, processes and stores satellite scans of fields."""

    def __init__(self, session: Session, imagery: FieldImagery, pricer: ScanPricer, lookback_days: int):
        self.session = session
        self.imagery = imagery
        self.pricer = pricer
        self.lookback_days = lookback_days
        self.analyzer = HealthAnalyzer()

    def quote(self, field: Field) -> ScanQuote:
        observation, skipped = self.imagery.latest_clear(field.shape(), default_since(self.lookback_days))

        return ScanQuote(
            field_id=field.id,
            price=self.pricer.scan(field.hectares),
            scene=observation.scene if observation else None,
            cloud_fraction=round(observation.cloud_fraction, 3) if observation else None,
            skipped=skipped,
        )

    def unfinished(self, field_id: int) -> bool:
        """True while a scan of the field is waiting for payment or still being made."""
        return self.session.scalar(select(exists().where(Scan.field_id == field_id, Scan.status.in_(UNFINISHED))))

    def process(self, scan: Scan) -> None:
        """Reads the scan's scene over the field, builds the health map, and queues the AI report."""
        field = scan.field
        shape = field.shape()
        if scan.scene_id:
            observation = self.imagery.observe(self.imagery.catalog.get(scan.scene_id), shape)
        else:
            observation, _ = self.imagery.latest_clear(shape, default_since(self.lookback_days))

        if observation is None:
            scan.status = "no_clear_image"
            scan.completed_at = datetime.now(timezone.utc)
            return

        previous = self._previous(scan, observation.scene)
        growth = field.growth(observation.scene.acquired_at.date())
        ndvi = observation.ndvi()
        same_grid = previous is not None and _same_window(previous, observation)
        analysis = self.analyzer.analyse(ndvi, observation.inside, growth, _load_grid(previous.ndvi_grid) if same_grid else None)

        self._store(scan, observation, growth, analysis, ndvi, previous)
        JobQueue(self.session).enqueue("report", {"scan_id": scan.id}, dedupe_key=f"report:{scan.id}")

    def _previous(self, scan: Scan, scene: Scene) -> Scan | None:
        """The latest finished scan of an earlier image of the same field."""
        return self.session.scalars(
            select(Scan)
            .where(Scan.field_id == scan.field_id, Scan.status == "done", Scan.id != scan.id,
                   Scan.acquired_at < scene.acquired_at)
            .order_by(Scan.acquired_at.desc(), Scan.id.desc())
            .limit(1)
        ).first()

    @staticmethod
    def _store(scan: Scan, observation: FieldObservation, growth: GrowthStatus, analysis: HealthAnalysis,
               ndvi: np.ndarray, previous: Scan | None) -> None:
        scan.scene_id = observation.scene.id
        scan.acquired_at = observation.scene.acquired_at
        scan.cloud_fraction = round(observation.cloud_fraction, 3)
        scan.previous_scan_id = previous.id if previous else None
        scan.growth = {
            "stage": growth.stage.value,
            "label_en": growth.label("en"),
            "label_ha": growth.label("ha"),
            "week": growth.week,
            "total_weeks": growth.total_weeks,
            "days_since_planting": growth.days_since_planting,
            "expected_ndvi": growth.expected_ndvi,
            "expected_decline": growth.expected_decline,
        }
        scan.summary = analysis.summary.as_dict()
        scan.image_corners = observation.corners_lonlat
        scan.health_png = analysis.health_png()
        scan.change_png = analysis.change_png()
        scan.ndvi_grid = _dump_grid(ndvi)
        scan.status = "done"
        scan.completed_at = datetime.now(timezone.utc)


def _dump_grid(grid: np.ndarray) -> bytes:
    buffer = io.BytesIO()
    np.save(buffer, grid.astype("float16"), allow_pickle=False)
    return buffer.getvalue()


def _load_grid(blob: bytes | None) -> np.ndarray | None:
    if not blob:
        return None
    return np.load(io.BytesIO(blob), allow_pickle=False).astype("float32")


def _same_window(previous: Scan, observation: FieldObservation) -> bool:
    """True when the earlier scan's pixels line up with this one: same tile and same area, so an edited outline starts afresh."""
    if previous.scene_id.split("_")[1] != observation.scene.tile or not previous.image_corners:
        return False

    return np.allclose(previous.image_corners, observation.corners_lonlat)
