from dataclasses import dataclass

import mgrs
from pyproj import Geod
from shapely import force_2d
from shapely.errors import ShapelyError
from shapely.geometry import Point, Polygon, mapping, shape

_GEOD = Geod(ellps="WGS84")
_MGRS = mgrs.MGRS()

MAX_FIELD_HECTARES = 500.0


class FieldShapeError(ValueError):
    pass


@dataclass(frozen=True)
class FieldShape:
    """A field boundary in WGS84 longitude/latitude."""

    polygon: Polygon

    @classmethod
    def from_geojson(cls, geometry: dict) -> "FieldShape":
        if geometry.get("type") != "Polygon":
            raise FieldShapeError("Draw the field as one shape")

        try:
            polygon = force_2d(shape(geometry))
        except (ValueError, TypeError, ShapelyError) as exc:
            raise FieldShapeError("We couldn't read that outline. Try drawing it again.") from exc

        if not polygon.is_valid or polygon.is_empty:
            raise FieldShapeError("The outline crosses itself. Tap the corners in order around the field.")
        if not (-180 <= polygon.bounds[0] and polygon.bounds[2] <= 180 and -90 <= polygon.bounds[1] and polygon.bounds[3] <= 90):
            raise FieldShapeError("Coordinates must be longitude, latitude in degrees")

        field = cls(polygon)

        if field.hectares > MAX_FIELD_HECTARES:
            raise FieldShapeError(f"That field is bigger than {MAX_FIELD_HECTARES:.0f} hectares. Draw a smaller one.")

        return field

    @classmethod
    def from_pin(cls, lon: float, lat: float, hectares: float) -> "FieldShape":
        """A square field of the given size centred on a dropped pin."""
        if not 0 < hectares <= MAX_FIELD_HECTARES:
            raise FieldShapeError(f"Set a size above 0 and up to {MAX_FIELD_HECTARES:.0f} hectares")

        half_side = (hectares * 10_000) ** 0.5 / 2
        east_lon, _, _ = _GEOD.fwd(lon, lat, 90, half_side)
        _, north_lat, _ = _GEOD.fwd(lon, lat, 0, half_side)
        d_lon, d_lat = east_lon - lon, north_lat - lat
        polygon = Polygon(
            [(lon - d_lon, lat - d_lat), (lon + d_lon, lat - d_lat), (lon + d_lon, lat + d_lat), (lon - d_lon, lat + d_lat)]
        )

        return cls(polygon)

    @property
    def hectares(self) -> float:
        area, _ = _GEOD.geometry_area_perimeter(self.polygon)
        return abs(area) / 10_000

    @property
    def centroid(self) -> Point:
        return self.polygon.centroid

    @property
    def mgrs_tile(self) -> str:
        """The 100 km Sentinel-2 tile (for example 32PMU) that holds the field's centre."""
        c = self.centroid
        return _MGRS.toMGRS(c.y, c.x, MGRSPrecision=0)

    @property
    def candidate_tiles(self) -> list[str]:
        """Tiles that may cover the whole field: the centre's tile first, then those of the outline's corners."""
        minx, miny, maxx, maxy = self.polygon.bounds
        points = [(self.centroid.x, self.centroid.y), (minx, maxy), (maxx, maxy), (minx, miny), (maxx, miny)]

        return list(dict.fromkeys(_MGRS.toMGRS(lat, lon, MGRSPrecision=0) for lon, lat in points))

    def geojson(self) -> dict:
        return mapping(self.polygon)

    def wkt(self) -> str:
        return self.polygon.wkt


def tile_path(tile: str) -> tuple[str, str, str]:
    """Splits an MGRS tile id into the zone, latitude band and square used in bucket paths."""
    zone = tile[:-3].lstrip("0")
    return zone, tile[-3], tile[-2:]
