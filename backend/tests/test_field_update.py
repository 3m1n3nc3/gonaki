from types import SimpleNamespace

import pytest

from gonaki.api.schemas import FieldUpdate
from gonaki.core.geo import FieldShape, FieldShapeError
from gonaki.db.models import Field
from gonaki.services.scans import _same_window

SQUARE = {"type": "Polygon", "coordinates": [[[8.43, 11.77], [8.44, 11.77], [8.44, 11.78], [8.43, 11.78], [8.43, 11.77]]]}


def _field() -> Field:
    shape = FieldShape.from_pin(8.430, 11.770, 1.0)
    field = Field(name="Kura plot", crop="tomato", season="dry")
    field.reshape(shape)
    return field


def test_new_outline_updates_size_and_tile():
    field = _field()

    FieldUpdate(name="Kura east", boundary=SQUARE).apply_to(field)

    assert field.name == "Kura east"
    assert field.hectares == pytest.approx(FieldShape.from_geojson(SQUARE).hectares)
    assert field.mgrs_tile == "32PMU"


def test_crop_that_does_not_fit_the_season_changes_nothing():
    field = _field()

    with pytest.raises(ValueError, match="Sorghum"):
        FieldUpdate(name="Renamed", crop="sorghum").apply_to(field)

    assert (field.name, field.crop) == ("Kura plot", "tomato")


def test_crossing_outline_changes_nothing():
    field = _field()
    before = field.hectares
    bowtie = {"type": "Polygon", "coordinates": [[[8.0, 11.0], [8.01, 11.01], [8.01, 11.0], [8.0, 11.01], [8.0, 11.0]]]}

    with pytest.raises(FieldShapeError):
        FieldUpdate(crop="maize", boundary=bowtie).apply_to(field)

    assert (field.crop, field.hectares) == ("tomato", before)


def test_crop_and_season_can_change_together():
    field = _field()

    FieldUpdate(crop="sorghum", season="rainy").apply_to(field)

    assert (field.crop, field.season) == ("sorghum", "rainy")


def test_scans_compare_only_when_the_image_window_matches():
    corners = [[8.43, 11.78], [8.44, 11.78], [8.44, 11.77], [8.43, 11.77]]
    previous = SimpleNamespace(scene_id="S2B_32PMU_20261201_0_L2A", image_corners=corners)
    observation = SimpleNamespace(scene=SimpleNamespace(tile="32PMU"), corners_lonlat=corners)
    redrawn = SimpleNamespace(scene=SimpleNamespace(tile="32PMU"), corners_lonlat=[[x + 0.001, y] for x, y in corners])

    assert _same_window(previous, observation)
    assert not _same_window(previous, redrawn)
