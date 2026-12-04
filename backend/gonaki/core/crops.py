from dataclasses import dataclass
from datetime import date, timedelta
from enum import StrEnum


class Season(StrEnum):
    RAINY = "rainy"
    DRY = "dry"


class Stage(StrEnum):
    NOT_PLANTED = "not_planted"
    EMERGENCE = "emergence"
    VEGETATIVE = "vegetative"
    PEAK = "peak"
    MATURING = "maturing"
    HARVEST = "harvest"
    AFTER_HARVEST = "after_harvest"


STAGE_LABELS = {
    Stage.NOT_PLANTED: ("Not planted yet", "Ba a shuka ba tukuna"),
    Stage.EMERGENCE: ("Seedlings coming up", "Tsiro yana fitowa"),
    Stage.VEGETATIVE: ("Leafy growth", "Girman ganye"),
    Stage.PEAK: ("Flowering and fruiting", "Fure da 'ya'ya"),
    Stage.MATURING: ("Ripening", "Nuna"),
    Stage.HARVEST: ("Harvest time", "Lokacin girbi"),
    Stage.AFTER_HARVEST: ("After harvest", "Bayan girbi"),
}

# Share of the crop's duration at which each stage ends.
STAGE_ENDS = [
    (Stage.EMERGENCE, 0.10),
    (Stage.VEGETATIVE, 0.45),
    (Stage.PEAK, 0.75),
    (Stage.MATURING, 0.92),
    (Stage.HARVEST, 1.05),
]


@dataclass(frozen=True)
class Crop:
    """Typical growth of one crop in northern Nigeria, used to read NDVI against what the season should look like."""

    key: str
    name: str
    name_ha: str
    days_to_harvest: int
    peak_ndvi: float
    seasons: tuple[Season, ...]
    rainy_planting: tuple[int, int] | None = None
    dry_planting: tuple[int, int] | None = None

    def default_planting(self, season: Season, today: date) -> date:
        """The middle of the usual planting window for the season that is most recently under way."""
        month_day = self.dry_planting if season is Season.DRY else self.rainy_planting
        if month_day is None:
            raise ValueError(f"{self.name} is not grown in the {season.value} season")

        month, day = month_day
        planted = date(today.year, month, day)

        return planted if planted <= today else date(today.year - 1, month, day)


CROPS: dict[str, Crop] = {
    c.key: c
    for c in [
        Crop("tomato", "Tomato", "Tumatir", 110, 0.70, (Season.DRY, Season.RAINY), (7, 1), (11, 1)),
        Crop("onion", "Onion", "Albasa", 120, 0.55, (Season.DRY,), None, (11, 15)),
        Crop("pepper", "Pepper", "Barkono", 120, 0.70, (Season.DRY, Season.RAINY), (6, 20), (11, 1)),
        Crop("rice", "Rice", "Shinkafa", 120, 0.80, (Season.RAINY, Season.DRY), (7, 1), (12, 15)),
        Crop("maize", "Maize", "Masara", 100, 0.80, (Season.RAINY, Season.DRY), (6, 15), (12, 1)),
        Crop("sorghum", "Sorghum", "Dawa", 120, 0.72, (Season.RAINY,), (6, 15), None),
        Crop("millet", "Millet", "Gero", 90, 0.62, (Season.RAINY,), (6, 10), None),
        Crop("soybean", "Soybean", "Waken soya", 105, 0.80, (Season.RAINY,), (7, 1), None),
        Crop("cowpea", "Cowpea", "Wake", 80, 0.68, (Season.RAINY, Season.DRY), (7, 15), (12, 1)),
        Crop("groundnut", "Groundnut", "Gyada", 110, 0.70, (Season.RAINY,), (6, 20), None),
        Crop("wheat", "Wheat", "Alkama", 100, 0.75, (Season.DRY,), None, (11, 20)),
    ]
}


@dataclass(frozen=True)
class GrowthStatus:
    stage: Stage
    days_since_planting: int
    week: int
    total_weeks: int
    expected_ndvi: float
    expected_decline: bool

    def label(self, lang: str = "en") -> str:
        english, hausa = STAGE_LABELS[self.stage]
        return hausa if lang == "ha" else english


class CropCalendar:
    """Places a field on its crop's growth curve so a harvest dip is not reported as stress."""

    BARE_SOIL_NDVI = 0.18
    HARVEST_NDVI_SHARE = 0.45

    def __init__(self, crop: Crop):
        self.crop = crop

    @classmethod
    def for_key(cls, key: str) -> "CropCalendar":
        return cls(CROPS[key])

    def status(self, planted_on: date, on: date) -> GrowthStatus:
        days = (on - planted_on).days
        progress = days / self.crop.days_to_harvest
        stage = self._stage(progress)

        return GrowthStatus(
            stage=stage,
            days_since_planting=days,
            week=max(days // 7 + 1, 0),
            total_weeks=round(self.crop.days_to_harvest / 7),
            expected_ndvi=round(self.expected_ndvi(progress), 3),
            expected_decline=stage in (Stage.MATURING, Stage.HARVEST, Stage.AFTER_HARVEST),
        )

    def expected_ndvi(self, progress: float) -> float:
        """Typical whole-field NDVI at a point in the season: rises to the crop's peak, then falls towards harvest."""
        peak = self.crop.peak_ndvi
        bare = self.BARE_SOIL_NDVI
        emerged, leafy, peaked, harvested = STAGE_ENDS[0][1], STAGE_ENDS[1][1], STAGE_ENDS[2][1], STAGE_ENDS[-1][1]

        if progress < 0:
            return bare
        if progress < emerged:
            return bare + (peak * 0.35 - bare) * (progress / emerged)
        if progress < leafy:
            return peak * 0.35 + peak * 0.65 * ((progress - emerged) / (leafy - emerged))
        if progress < peaked:
            return peak
        if progress < harvested:
            return peak - peak * (1 - self.HARVEST_NDVI_SHARE) * ((progress - peaked) / (harvested - peaked))
        return bare

    def typical_curve(self, planted_on: date, weeks: int | None = None) -> list[tuple[date, float]]:
        """Weekly expected NDVI from planting to harvest, for the season history chart."""
        weeks = weeks or round(self.crop.days_to_harvest / 7)

        return [
            (planted_on + timedelta(weeks=w), round(self.expected_ndvi(w * 7 / self.crop.days_to_harvest), 3))
            for w in range(weeks + 1)
        ]

    @staticmethod
    def _stage(progress: float) -> Stage:
        if progress < 0:
            return Stage.NOT_PLANTED
        for stage, end in STAGE_ENDS:
            if progress < end:
                return stage
        return Stage.AFTER_HARVEST
