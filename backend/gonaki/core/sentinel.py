import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

import httpx
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.features import geometry_mask
from rasterio.windows import Window, from_bounds
from rasterio.windows import bounds as window_bounds
from shapely.geometry import mapping
from shapely.ops import transform as shapely_transform

from gonaki.core.geo import FieldShape, tile_path

COLLECTION = "sentinel-s2-l2a-cogs"
SCL_UNUSABLE = {0, 1, 3, 8, 9, 10, 11}
REFLECTANCE_OFFSET_BASELINE = 4.0
MIN_DATA_COVERAGE = 0.99


@dataclass(frozen=True)
class Scene:
    """One Sentinel-2 L2A acquisition of one MGRS tile in the public COG bucket."""

    id: str
    tile: str
    acquired_at: datetime
    cloud_cover: float
    processing_baseline: float
    base_url: str

    def band_url(self, band: str) -> str:
        return f"{self.base_url}/{band}.tif"

    @property
    def reflectance_offset(self) -> int:
        return 1000 if self.processing_baseline >= REFLECTANCE_OFFSET_BASELINE else 0


class SceneCatalog:
    """Lists scenes for a tile straight from the bucket, newest first, with a short in-memory cache."""

    def __init__(self, bucket_url: str, cache_seconds: int = 1800, client: httpx.Client | None = None):
        self.bucket_url = bucket_url.rstrip("/")
        self.cache_seconds = cache_seconds
        self.client = client or httpx.Client(timeout=30)
        self._cache: dict[tuple[str, int, int], tuple[float, list[Scene]]] = {}
        self._lock = threading.Lock()

    def scenes(self, tile: str, since: date, until: date | None = None) -> list[Scene]:
        until = until or datetime.now(timezone.utc).date()
        found: list[Scene] = []

        for year, month in self._months(since, until):
            found.extend(self._month(tile, year, month))

        in_range = [s for s in found if since <= s.acquired_at.date() <= until]
        return sorted(in_range, key=lambda s: s.acquired_at, reverse=True)

    def get(self, scene_id: str) -> Scene:
        """Loads one scene by id, for example S2B_32PMU_20261202_0_L2A."""
        _, tile, day, _, _ = scene_id.split("_")
        zone, band, square = tile_path(tile)
        folder = f"{COLLECTION}/{zone}/{band}/{square}/{day[:4]}/{int(day[4:6])}/{scene_id}/"

        return self._scene(tile, folder)

    def _month(self, tile: str, year: int, month: int) -> list[Scene]:
        key = (tile, year, month)

        with self._lock:
            cached = self._cache.get(key)
        if cached and time.monotonic() - cached[0] < self.cache_seconds:
            return cached[1]

        zone, band, square = tile_path(tile)
        prefix = f"{COLLECTION}/{zone}/{band}/{square}/{year}/{month}/"
        listing = self.client.get(f"{self.bucket_url}/", params={"list-type": "2", "prefix": prefix, "delimiter": "/"})
        listing.raise_for_status()
        folders = re.findall(r"<Prefix>([^<]*_L2A/)</Prefix>", listing.text)
        with ThreadPoolExecutor(max_workers=8) as pool:
            scenes = list(pool.map(lambda folder: self._scene(tile, folder), folders))

        with self._lock:
            now = time.monotonic()
            self._cache = {k: v for k, v in self._cache.items() if now - v[0] < self.cache_seconds}
            self._cache[key] = (now, scenes)

        return scenes

    def _scene(self, tile: str, folder: str) -> Scene:
        scene_id = folder.rstrip("/").split("/")[-1]
        base_url = f"{self.bucket_url}/{folder.rstrip('/')}"
        meta = self.client.get(f"{base_url}/{scene_id}.json")
        meta.raise_for_status()
        props = meta.json()["properties"]

        return Scene(
            id=scene_id,
            tile=tile,
            acquired_at=datetime.fromisoformat(props["datetime"].replace("Z", "+00:00")),
            cloud_cover=float(props.get("eo:cloud_cover", 100)),
            processing_baseline=float(props.get("s2:processing_baseline", REFLECTANCE_OFFSET_BASELINE)),
            base_url=base_url,
        )

    @staticmethod
    def _months(since: date, until: date):
        year, month = since.year, since.month
        while (year, month) <= (until.year, until.month):
            yield year, month
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)


@dataclass
class FieldObservation:
    """Reflectance and cloud mask for the pixels around one field in one scene."""

    scene: Scene
    red: np.ndarray
    nir: np.ndarray
    usable: np.ndarray
    inside: np.ndarray
    transform: rasterio.Affine
    crs: rasterio.crs.CRS
    corners_lonlat: list[list[float]] = field(default_factory=list)

    @property
    def field_pixels(self) -> int:
        return int(self.inside.sum())

    @property
    def data_coverage(self) -> float:
        if not self.field_pixels:
            return 0.0
        has_data = (self.red > 0) & (self.nir > 0)
        return float((has_data & self.inside).sum() / self.field_pixels)

    @property
    def cloud_fraction(self) -> float:
        if not self.field_pixels:
            return 1.0
        return 1.0 - float((self.usable & self.inside).sum() / self.field_pixels)

    def ndvi(self) -> np.ndarray:
        """NDVI per pixel, NaN outside the field or under cloud."""
        offset = self.scene.reflectance_offset
        red = np.clip(self.red.astype("float32") - offset, 0, None)
        nir = np.clip(self.nir.astype("float32") - offset, 0, None)
        total = nir + red

        with np.errstate(divide="ignore", invalid="ignore"):
            values = np.where(total > 0, (nir - red) / total, np.nan)
        values[~(self.inside & self.usable)] = np.nan

        return values


class FieldImagery:
    """Reads only the pixels around a field from the cloud-optimised GeoTIFFs and finds clear scenes."""

    def __init__(self, catalog: SceneCatalog, max_cloud_fraction: float = 0.1, max_scenes_checked: int = 8):
        self.catalog = catalog
        self.max_cloud_fraction = max_cloud_fraction
        self.max_scenes_checked = max_scenes_checked

    def observe(self, scene: Scene, shape: FieldShape) -> FieldObservation:
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES"):
            with rasterio.open(scene.band_url("B04")) as red_src:
                to_utm = Transformer.from_crs("EPSG:4326", red_src.crs, always_xy=True)
                polygon_utm = shapely_transform(to_utm.transform, shape.polygon)
                window = self._window(red_src, polygon_utm.bounds)
                red = red_src.read(1, window=window, boundless=True, fill_value=0)
                transform = red_src.window_transform(window)
                crs = red_src.crs
                window_box = window_bounds(window, red_src.transform)
            with rasterio.open(scene.band_url("B08")) as nir_src:
                nir = nir_src.read(1, window=window, boundless=True, fill_value=0)
            with rasterio.open(scene.band_url("SCL")) as scl_src:
                scl_window = from_bounds(*window_box, transform=scl_src.transform)
                scl = scl_src.read(
                    1, window=scl_window, out_shape=red.shape, resampling=Resampling.nearest, boundless=True, fill_value=0
                )

        inside = geometry_mask([mapping(polygon_utm)], out_shape=red.shape, transform=transform, invert=True, all_touched=False)
        if not inside.any():
            inside = geometry_mask([mapping(polygon_utm)], out_shape=red.shape, transform=transform, invert=True, all_touched=True)
        usable = ~np.isin(scl, list(SCL_UNUSABLE))

        return FieldObservation(
            scene=scene,
            red=red,
            nir=nir,
            usable=usable,
            inside=inside,
            transform=transform,
            crs=crs,
            corners_lonlat=self._corners(transform, red.shape, crs),
        )

    def latest_clear(self, shape: FieldShape, since: date) -> tuple[FieldObservation | None, list[Scene]]:
        """The newest scene where the field is fully imaged and mostly cloud-free, plus the scenes skipped on the way."""
        skipped: list[Scene] = []
        scenes = [s for tile in shape.candidate_tiles for s in self.catalog.scenes(tile, since)]
        scenes.sort(key=lambda s: (s.acquired_at, -s.cloud_cover), reverse=True)

        for scene in scenes[: self.max_scenes_checked]:
            observation = self.observe(scene, shape)
            if observation.data_coverage >= MIN_DATA_COVERAGE and observation.cloud_fraction <= self.max_cloud_fraction:
                return observation, skipped
            skipped.append(scene)

        return None, skipped

    @staticmethod
    def _window(src, bounds: tuple[float, float, float, float]) -> Window:
        pad = 2 * src.res[0]
        minx, miny, maxx, maxy = bounds
        window = from_bounds(minx - pad, miny - pad, maxx + pad, maxy + pad, transform=src.transform)

        return window.round_offsets().round_lengths()

    @staticmethod
    def _corners(transform, shape: tuple[int, int], crs) -> list[list[float]]:
        """Top-left, top-right, bottom-right, bottom-left image corners in lon/lat, the order MapLibre expects."""
        to_lonlat = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
        height, width = shape
        corners = [(0, 0), (width, 0), (width, height), (0, height)]


        return [list(to_lonlat.transform(*(transform @ (col, row)))) for col, row in corners]


def default_since(lookback_days: int) -> date:
    return datetime.now(timezone.utc).date() - timedelta(days=lookback_days)
