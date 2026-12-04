import io
import math
from dataclasses import asdict, dataclass, field
from enum import IntEnum

import numpy as np
from PIL import Image

from gonaki.core.crops import GrowthStatus, Stage

PIXEL_HECTARES = 0.01
CHANGE_THRESHOLD = 0.08
RENDER_SCALE = 8
MIN_PIXELS_FOR_FIELD_REFERENCE = 20


class HealthClass(IntEnum):
    OUTSIDE = 0
    HEALTHY = 1
    WEAKENING = 2
    STRESSED = 3
    NO_DATA = 4


CLASS_COLOURS = {
    HealthClass.HEALTHY: (62, 154, 87, 235),
    HealthClass.WEAKENING: (227, 181, 60, 235),
    HealthClass.STRESSED: (168, 50, 31, 235),
    HealthClass.NO_DATA: (150, 150, 150, 140),
}
WEAKENED_COLOUR = (168, 50, 31, 220)
IMPROVED_COLOUR = (40, 110, 200, 200)

COMPASS = ["east", "north-east", "north", "north-west", "west", "south-west", "south", "south-east"]


@dataclass
class Patch:
    """Where in the field a group of pixels sits, and how big it is."""

    hectares: float
    direction: str
    share: float


@dataclass
class HealthSummary:
    mean_ndvi: float | None
    expected_ndvi: float
    reference_ndvi: float | None
    healthy_ha: float
    weakening_ha: float
    stressed_ha: float
    no_data_ha: float
    field_ha: float
    overall: str
    stressed_patch: Patch | None = None
    change_mean: float | None = None
    weakened_ha: float = 0.0
    improved_ha: float = 0.0
    weakened_patch: Patch | None = None
    zones: dict[str, float] = field(default_factory=dict)

    def as_dict(self) -> dict:
        return asdict(self)


@dataclass
class HealthAnalysis:
    classes: np.ndarray
    ndvi: np.ndarray
    change: np.ndarray | None
    summary: HealthSummary

    def health_png(self) -> bytes:
        rgba = np.zeros((*self.classes.shape, 4), dtype=np.uint8)
        for cls, colour in CLASS_COLOURS.items():
            rgba[self.classes == cls] = colour

        return _png(rgba)

    def change_png(self) -> bytes | None:
        if self.change is None:
            return None

        rgba = np.zeros((*self.classes.shape, 4), dtype=np.uint8)
        rgba[self.change <= -CHANGE_THRESHOLD] = WEAKENED_COLOUR
        rgba[self.change >= CHANGE_THRESHOLD] = IMPROVED_COLOUR

        return _png(rgba)


class HealthAnalyzer:
    """Turns an NDVI grid into health classes, measured against the crop calendar and the field's own best parts."""

    def analyse(self, ndvi: np.ndarray, inside: np.ndarray, growth: GrowthStatus, previous: np.ndarray | None) -> HealthAnalysis:
        valid = inside & ~np.isnan(ndvi)
        reference = self._reference(ndvi[valid], growth)
        classes = self._classify(ndvi, inside, valid, reference, growth)
        change = self._change(ndvi, previous, valid)

        summary = self._summarise(ndvi, inside, valid, classes, change, reference, growth)
        return HealthAnalysis(classes=classes, ndvi=ndvi, change=change, summary=summary)

    @staticmethod
    def _reference(values: np.ndarray, growth: GrowthStatus) -> float | None:
        """Blend of the crop's typical NDVI for this week and the field's own strong pixels."""
        if values.size == 0:
            return None
        if values.size < MIN_PIXELS_FOR_FIELD_REFERENCE:
            return growth.expected_ndvi

        field_best = float(np.percentile(values, 80))
        return round((growth.expected_ndvi + field_best) / 2, 3)

    @staticmethod
    def _classify(ndvi, inside, valid, reference, growth: GrowthStatus) -> np.ndarray:
        classes = np.full(ndvi.shape, HealthClass.OUTSIDE, dtype=np.uint8)
        classes[inside & ~valid] = HealthClass.NO_DATA
        if reference is None:
            return classes

        values = np.where(valid, ndvi, 0)
        if reference < 0.3:
            healthy = values >= reference - 0.05
            weakening = values >= reference - 0.12
        else:
            ratio = values / reference
            healthy_cut, weak_cut = (0.75, 0.55) if growth.expected_decline else (0.85, 0.65)
            healthy = ratio >= healthy_cut
            weakening = ratio >= weak_cut

        classes[valid & healthy] = HealthClass.HEALTHY
        classes[valid & ~healthy & weakening] = HealthClass.WEAKENING
        classes[valid & ~weakening] = HealthClass.STRESSED

        return classes

    @staticmethod
    def _change(ndvi: np.ndarray, previous: np.ndarray | None, valid: np.ndarray) -> np.ndarray | None:
        if previous is None or previous.shape != ndvi.shape:
            return None

        change = ndvi - previous
        change[~valid | np.isnan(previous)] = np.nan
        return change

    def _summarise(self, ndvi, inside, valid, classes, change, reference, growth: GrowthStatus) -> HealthSummary:
        count = lambda mask: int(mask.sum())  # noqa: E731
        field_px = count(inside)
        stressed = classes == HealthClass.STRESSED
        weakening = classes == HealthClass.WEAKENING

        summary = HealthSummary(
            mean_ndvi=round(float(np.nanmean(ndvi[valid])), 3) if valid.any() else None,
            expected_ndvi=growth.expected_ndvi,
            reference_ndvi=reference,
            healthy_ha=round(count(classes == HealthClass.HEALTHY) * PIXEL_HECTARES, 2),
            weakening_ha=round(count(weakening) * PIXEL_HECTARES, 2),
            stressed_ha=round(count(stressed) * PIXEL_HECTARES, 2),
            no_data_ha=round(count(classes == HealthClass.NO_DATA) * PIXEL_HECTARES, 2),
            field_ha=round(field_px * PIXEL_HECTARES, 2),
            overall=self._overall(classes, valid, growth),
            stressed_patch=self._patch(stressed | weakening, inside),
            zones=self._zones(ndvi, valid),
        )

        if change is not None:
            known = ~np.isnan(change)
            weakened = known & (change <= -CHANGE_THRESHOLD)
            improved = known & (change >= CHANGE_THRESHOLD)
            summary.change_mean = round(float(np.nanmean(change)), 3) if known.any() else None
            summary.weakened_ha = round(count(weakened) * PIXEL_HECTARES, 2)
            summary.improved_ha = round(count(improved) * PIXEL_HECTARES, 2)
            summary.weakened_patch = self._patch(weakened, inside)

        return summary

    @staticmethod
    def _overall(classes: np.ndarray, valid: np.ndarray, growth: GrowthStatus) -> str:
        total = int(valid.sum())
        if total == 0:
            return "no_data"
        if growth.stage in (Stage.NOT_PLANTED, Stage.AFTER_HARVEST):
            return "out_of_season"

        stressed = (classes == HealthClass.STRESSED).sum() / total
        weakening = (classes == HealthClass.WEAKENING).sum() / total
        if stressed >= 0.10:
            return "stressed"
        if stressed + weakening >= 0.15:
            return "weakening"
        return "healthy"

    @staticmethod
    def _patch(mask: np.ndarray, inside: np.ndarray) -> Patch | None:
        """Compass direction of a group of pixels from the field's centre, or 'spread' when they are scattered."""
        if not mask.any():
            return None

        rows, cols = np.nonzero(inside)
        centre_r, centre_c = rows.mean(), cols.mean()
        radius = max(rows.max() - rows.min(), cols.max() - cols.min(), 1) / 2
        p_rows, p_cols = np.nonzero(mask)
        d_east, d_north = p_cols.mean() - centre_c, centre_r - p_rows.mean()
        share = float(mask.sum() / inside.sum())

        if math.hypot(d_east, d_north) < radius * 0.25:
            direction = "spread" if share > 0.3 else "centre"
        else:
            angle = math.degrees(math.atan2(d_north, d_east)) % 360
            direction = COMPASS[int(((angle + 22.5) % 360) // 45)]

        return Patch(hectares=round(int(mask.sum()) * PIXEL_HECTARES, 2), direction=direction, share=round(share, 3))

    @staticmethod
    def _zones(ndvi: np.ndarray, valid: np.ndarray) -> dict[str, float]:
        """Mean NDVI of the field's north, south, east and west thirds."""
        rows, cols = np.nonzero(valid)
        if rows.size == 0:
            return {}

        r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
        h, w = r1 - r0, c1 - c0
        thirds = {
            "north": (slice(r0, r0 + max(h // 3, 1)), slice(c0, c1)),
            "south": (slice(r1 - max(h // 3, 1), r1), slice(c0, c1)),
            "west": (slice(r0, r1), slice(c0, c0 + max(w // 3, 1))),
            "east": (slice(r0, r1), slice(c1 - max(w // 3, 1), c1)),
        }
        zones = {}
        for name, (rs, cs) in thirds.items():
            values = ndvi[rs, cs][valid[rs, cs]]
            if values.size:
                zones[name] = round(float(values.mean()), 3)

        return zones


def _png(rgba: np.ndarray) -> bytes:
    image = Image.fromarray(rgba, "RGBA")
    image = image.resize((image.width * RENDER_SCALE, image.height * RENDER_SCALE), Image.Resampling.NEAREST)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)

    return buffer.getvalue()
