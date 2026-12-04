from datetime import date

import numpy as np
import pytest

from gonaki.core.crops import CropCalendar, Stage
from gonaki.core.geo import FieldShape, FieldShapeError, tile_path
from gonaki.core.health import HealthAnalyzer, HealthClass
from gonaki.core.pricing import ScanPricer


def test_pin_field_has_requested_area_and_tile():
    field = FieldShape.from_pin(8.430, 11.770, 5.0)

    assert field.hectares == pytest.approx(5.0, rel=0.01)
    assert field.mgrs_tile == "32PMU"
    assert tile_path(field.mgrs_tile) == ("32", "P", "MU")


def test_self_crossing_outline_is_rejected():
    bowtie = {"type": "Polygon", "coordinates": [[[8.0, 11.0], [8.01, 11.01], [8.01, 11.0], [8.0, 11.01], [8.0, 11.0]]]}

    with pytest.raises(FieldShapeError):
        FieldShape.from_geojson(bowtie)


def test_harvest_dip_is_expected_for_rainy_maize():
    calendar = CropCalendar.for_key("maize")

    mid = calendar.status(date(2026, 6, 15), date(2026, 8, 10))
    late = calendar.status(date(2026, 6, 15), date(2026, 9, 25))

    assert mid.stage is Stage.PEAK and not mid.expected_decline
    assert late.stage in (Stage.MATURING, Stage.HARVEST) and late.expected_decline
    assert late.expected_ndvi < mid.expected_ndvi


def test_west_edge_stress_is_located():
    calendar = CropCalendar.for_key("tomato")
    growth = calendar.status(date(2026, 11, 2), date(2026, 12, 20))
    ndvi = np.full((20, 20), 0.68, dtype="float32")
    ndvi[:, :4] = 0.25
    inside = np.ones((20, 20), dtype=bool)

    analysis = HealthAnalyzer().analyse(ndvi, inside, growth, previous=np.full((20, 20), 0.66, dtype="float32"))
    summary = analysis.summary

    assert summary.overall == "stressed"
    assert summary.stressed_patch.direction == "west"
    assert summary.stressed_ha == pytest.approx(0.8)
    assert summary.weakened_patch.direction == "west"
    assert (analysis.classes[:, :4] == HealthClass.STRESSED).all()
    assert analysis.health_png().startswith(b"\x89PNG")


def test_cloudy_pixels_are_no_data():
    growth = CropCalendar.for_key("rice").status(date(2026, 7, 1), date(2026, 8, 20))
    ndvi = np.full((10, 10), 0.8, dtype="float32")
    ndvi[:5] = np.nan

    analysis = HealthAnalyzer().analyse(ndvi, np.ones((10, 10), dtype=bool), growth, previous=None)

    assert analysis.summary.no_data_ha == pytest.approx(0.5)
    assert analysis.change is None


def test_pricing_rounds_up_to_ten_naira_with_minimum():
    pricer = ScanPricer(naira_per_hectare=60, minimum_naira=100, naira_per_ckb=10)

    assert pricer.scan(5.0).naira == 300
    assert pricer.scan(0.4).naira == 100
    assert pricer.scan(5.0).shannons == 30 * 100_000_000
