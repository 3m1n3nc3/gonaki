"use client";

import maplibregl, { type LngLatLike, type Map as MapLibre } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { PointDrag } from "./PointDrag";

const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const NORTHERN_NIGERIA: LngLatLike = [8.0, 11.5];

export type Ring = [number, number][];

export interface Overlay {
  url: string;
  corners: Ring;
}

export interface MapPoint {
  lon: number;
  lat: number;
  colour: string;
  size?: number;
}

const emptyFeature = { type: "FeatureCollection", features: [] } as GeoJSON.FeatureCollection;

/** A satellite map that can show a field outline, a health image laid over it, points being drawn, and marked places. */
export function MapView({ outline, overlay, drawing, points, onTap, onMovePoint, fitKey, center, className = "" }: {
  center?: [number, number] | null;
  outline?: Ring | null;
  overlay?: Overlay | null;
  drawing?: Ring | null;
  points?: MapPoint[];
  onTap?: (lngLat: [number, number]) => void;
  onMovePoint?: (index: number, lngLat: [number, number]) => void;
  fitKey?: string | number;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;
  const move = useRef(onMovePoint);
  move.current = onMovePoint;

  useEffect(() => {
    const instance = new maplibregl.Map({
      container: container.current!,
      center: NORTHERN_NIGERIA,
      zoom: 6,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          satellite: { type: "raster", tiles: [SATELLITE], tileSize: 256, maxzoom: 18, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" },
          outline: { type: "geojson", data: emptyFeature },
          drawing: { type: "geojson", data: emptyFeature },
          points: { type: "geojson", data: emptyFeature },
        },
        layers: [
          { id: "satellite", type: "raster", source: "satellite" },
          { id: "outline", type: "line", source: "outline", paint: { "line-color": "#ffffff", "line-width": 2.5 } },
          { id: "drawing-fill", type: "fill", source: "drawing", filter: ["==", "$type", "Polygon"], paint: { "fill-color": "#E3B53C", "fill-opacity": 0.25 } },
          { id: "drawing-line", type: "line", source: "drawing", paint: { "line-color": "#E3B53C", "line-width": 3 } },
          { id: "drawing-points", type: "circle", source: "drawing", filter: ["==", "$type", "Point"],
            paint: { "circle-radius": 7, "circle-color": "#ffffff", "circle-stroke-color": "#1D5C3A", "circle-stroke-width": 3 } },
          // Invisible, wider circles around each point so a finger can grab it.
          { id: "drawing-handles", type: "circle", source: "drawing", filter: ["==", "$type", "Point"],
            paint: { "circle-radius": 18, "circle-color": "#000000", "circle-opacity": 0 } },
          { id: "points", type: "circle", source: "points",
            paint: { "circle-radius": ["get", "size"], "circle-color": ["get", "colour"], "circle-opacity": 0.8, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } },
        ],
      },
    });
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    const drag = new PointDrag(instance, () => move.current);
    const handleAt = (point: maplibregl.PointLike) =>
      instance.queryRenderedFeatures(point, { layers: ["drawing-handles"] })[0]?.properties.index as number | undefined;
    const press = (event: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      const index = handleAt(event.point);
      if (index !== undefined) drag.start(event, index);
    };

    instance.on("click", (event) => {
      if (drag.justDropped || handleAt(event.point) !== undefined) return;

      tap.current?.([event.lngLat.lng, event.lngLat.lat]);
    });
    instance.on("dblclick", "drawing-handles", (event) => event.preventDefault());
    instance.on("mousedown", "drawing-handles", press);
    instance.on("touchstart", "drawing-handles", press);
    instance.on("mouseenter", "drawing-handles", () => { if (move.current && !drag.active) instance.getCanvas().style.cursor = "grab"; });
    instance.on("mouseleave", "drawing-handles", () => { if (!drag.active) instance.getCanvas().style.cursor = ""; });

    instance.on("load", () => setMap(instance));
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current!);

    return () => {
      drag.stop();
      resize.disconnect();
      instance.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const source = map.getSource("outline") as maplibregl.GeoJSONSource;

    source.setData(outline ? { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [outline] } } : emptyFeature);
  }, [map, outline]);

  useEffect(() => {
    if (!map || !outline?.length) return;
    const bounds = outline.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(outline[0], outline[0]));

    map.fitBounds(bounds, { padding: { top: 80, bottom: 48, left: 48, right: 48 }, duration: 0, maxZoom: 17 });
  }, [map, fitKey, !!outline?.length]);

  useEffect(() => {
    if (map && center) map.flyTo({ center, zoom: 16 });
  }, [map, center]);

  useEffect(() => {
    if (!map) return;
    if (map.getLayer("overlay")) map.removeLayer("overlay");
    if (map.getSource("overlay")) map.removeSource("overlay");
    if (!overlay) return;

    map.addSource("overlay", { type: "image", url: overlay.url, coordinates: overlay.corners.slice(0, 4) as [[number, number], [number, number], [number, number], [number, number]] });
    map.addLayer({ id: "overlay", type: "raster", source: "overlay", paint: { "raster-opacity": 0.85, "raster-resampling": "nearest" } }, "outline");
  }, [map, overlay]);

  useEffect(() => {
    if (!map) return;
    const points = drawing ?? [];
    const features: GeoJSON.Feature[] = points.map((p, index) => ({ type: "Feature", properties: { index }, geometry: { type: "Point", coordinates: p } }));
    if (points.length >= 3) features.unshift({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...points, points[0]]] } });
    else if (points.length === 2) features.unshift({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } });

    (map.getSource("drawing") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [map, drawing]);

  useEffect(() => {
    if (!map) return;
    const features: GeoJSON.Feature[] = (points ?? []).map((p) => ({
      type: "Feature",
      properties: { colour: p.colour, size: p.size ?? 6 },
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    }));

    (map.getSource("points") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [map, points]);

  return <div ref={container} className={`h-full w-full ${className}`} />;
}
