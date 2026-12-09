"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MapView, type Ring } from "@/components/MapView";
import { ErrorNote } from "@/components/Screen";
import { BackIcon, LocateIcon, UndoIcon } from "@/components/icons";
import { useApp } from "@/lib/app";
import { useLang } from "@/lib/i18n";
import type { Field } from "@/lib/types";
import { errorText } from "@/lib/util";

type Mode = "draw" | "pin";

export interface FieldDetails {
  name: string;
  crop: string;
  season: "dry" | "rainy";
  planted_on: string | null;
}

export type FieldShapeBody = { boundary: GeoJSON.Polygon } | { pin: { lon: number; lat: number; hectares: number } };

/** Corners of a saved field's outline, without the closing point that repeats the first. */
const corners = (field: Field) => field.boundary.coordinates[0].slice(0, -1) as Ring;

/** Puts a new corner into the outline's edge nearest to it, so adding a corner doesn't make the outline cross itself. */
function insertCorner(ring: Ring, point: [number, number]): Ring {
  if (ring.length < 3) return [...ring, point];

  const scale = Math.cos((point[1] * Math.PI) / 180);
  const distance = (a: [number, number], b: [number, number]) => {
    const [px, py, ax, ay, bx, by] = [point[0] * scale, point[1], a[0] * scale, a[1], b[0] * scale, b[1]];
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const along = length ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length)) : 0;

    return (px - ax - along * (bx - ax)) ** 2 + (py - ay - along * (by - ay)) ** 2;
  };
  let nearest = 0;
  ring.forEach((a, i) => {
    if (distance(a, ring[(i + 1) % ring.length]) < distance(ring[nearest], ring[(nearest + 1) % ring.length])) nearest = i;
  });

  return [...ring.slice(0, nearest + 1), point, ...ring.slice(nearest + 1)];
}

/** Gap between point moves that marks the start of a new drag, so undo takes back a whole drag at once. */
const NEW_DRAG_MS = 300;

/**
 * The map and form for a field. A new field can be drawn or pinned; a saved field shows its outline to reshape.
 * onSave gets the details and, when the shape is new or was changed, the shape.
 */
export function FieldForm({ field, back, saveLabel, onSave, children }: {
  field?: Field;
  back: string;
  saveLabel: string;
  onSave: (details: FieldDetails, shape: FieldShapeBody | null) => Promise<void>;
  children?: ReactNode;
}) {
  const { t, lang } = useLang();
  const { config } = useApp();
  const saved = useMemo(() => (field ? corners(field) : []), [field]);
  const savedOutline = useMemo(() => (field ? [...saved, saved[0]] : null), [field, saved]);
  const [mode, setMode] = useState<Mode>("draw");
  const [points, setPoints] = useState<Ring>(saved);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [size, setSize] = useState("1");
  const [centre, setCentre] = useState<[number, number] | null>(null);
  const [name, setName] = useState(field?.name ?? "");
  const [crop, setCrop] = useState(field?.crop ?? "tomato");
  const [season, setSeason] = useState<"dry" | "rainy">(field?.season ?? "dry");
  const [planted, setPlanted] = useState(field?.planted_on ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seasons = useMemo(() => config?.crops.find((c) => c.key === crop)?.seasons ?? ["dry", "rainy"], [config, crop]);
  const ready = mode === "draw" ? points.length >= 3 : pin !== null && Number(size) > 0;
  const reshaped = !field || JSON.stringify(points) !== JSON.stringify(saved);

  const [history, setHistory] = useState<Ring[]>([]);
  const lastMove = useRef(0);

  const change = (next: Ring) => {
    setHistory((h) => [...h, points]);
    setPoints(next);
  };
  const tap = (point: [number, number]) => {
    if (mode === "pin") return setPin(point);

    change(field ? insertCorner(points, point) : [...points, point]);
  };
  const movePoint = (index: number, point: [number, number]) => {
    if (mode === "pin") return setPin(point);

    if (Date.now() - lastMove.current > NEW_DRAG_MS) setHistory((h) => [...h, points]);
    lastMove.current = Date.now();
    setPoints((p) => p.map((q, i) => (i === index ? point : q)));
  };
  const undo = () => {
    if (mode === "pin") return setPin(null);

    setPoints(history.at(-1) ?? points);
    setHistory((h) => h.slice(0, -1));
  };
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => setCentre([p.coords.longitude, p.coords.latitude]));
  const pickCrop = (key: string) => {
    setCrop(key);
    const allowed = config?.crops.find((c) => c.key === key)?.seasons;
    if (allowed && !allowed.includes(season)) setSeason(allowed[0]);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const shape: FieldShapeBody | null = !reshaped ? null : mode === "draw"
      ? { boundary: { type: "Polygon", coordinates: [[...points, points[0]]] } }
      : { pin: { lon: pin![0], lat: pin![1], hectares: Number(size) } };

    try {
      await onSave({ name, crop, season, planted_on: planted || null }, shape);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const round = "flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-sm";

  return (
    <form onSubmit={submit} className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <div className="relative h-[46dvh] min-h-72">
        <MapView drawing={mode === "draw" ? points : pin ? [pin] : []} onTap={tap} onMovePoint={movePoint} center={centre}
          outline={savedOutline} />
        <div className="absolute inset-x-4 top-4 flex justify-between">
          <Link href={back} aria-label={t("back")} className={round}><BackIcon /></Link>
          <div className="flex gap-2">
            <button type="button" className={round} aria-label={t("undo")} onClick={undo}><UndoIcon /></button>
            <button type="button" className={round} aria-label={t("myLocation")} onClick={locate}><LocateIcon /></button>
          </div>
        </div>
        {!field && (
          <div className="absolute inset-x-4 bottom-4 flex gap-1 rounded-2xl bg-white p-1">
            <button type="button" className="seg" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>{t("drawOutline")}</button>
            <button type="button" className="seg" aria-pressed={mode === "pin"} onClick={() => setMode("pin")}>{t("dropPin")}</button>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-6">
        <span className="text-sm text-muted">{field ? t("editHint") : mode === "draw" ? t("drawHint") : t("pinHint")}</span>
        {mode === "pin" && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="size" className="label">{t("size")}</label>
            <input id="size" className="input" type="number" min="0.1" max="500" step="0.1" value={size} onChange={(e) => setSize(e.target.value)} />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fname" className="label">{t("fieldName")}</label>
          <input id="fname" className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex gap-3">
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="crop" className="label">{t("crop")}</label>
            <select id="crop" className="input" value={crop} onChange={(e) => pickCrop(e.target.value)}>
              {config?.crops.map((c) => <option key={c.key} value={c.key}>{lang === "ha" ? c.name_ha : c.name}</option>)}
            </select>
          </div>
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="pdate" className="label">{t("plantingDate")}</label>
            <input id="pdate" className="input" type="date" value={planted} onChange={(e) => setPlanted(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span id="seasonlbl" className="label">{t("season")}</span>
          <div role="group" aria-labelledby="seasonlbl" className="flex gap-1 rounded-2xl bg-white p-1">
            {(["dry", "rainy"] as const).map((s) => (
              <button key={s} type="button" className="seg" aria-pressed={season === s} disabled={!seasons.includes(s)}
                onClick={() => setSeason(s)}>{t(s)}</button>
            ))}
          </div>
        </div>
        <ErrorNote message={error} />
        <button className="btn mt-auto" disabled={!ready || busy}>{saveLabel}</button>
        {children}
      </div>
    </form>
  );
}
