"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { MapView, type Ring } from "@/components/MapView";
import { ErrorNote } from "@/components/Screen";
import { BackIcon, LocateIcon, UndoIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { errorText } from "@/lib/util";
import { useApp } from "@/lib/app";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";

type Mode = "draw" | "pin";

export default function DrawField() {
  useSignedIn();
  const router = useRouter();
  const { t, lang } = useLang();
  const { config } = useApp();
  const [mode, setMode] = useState<Mode>("draw");
  const [points, setPoints] = useState<Ring>([]);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [size, setSize] = useState("1");
  const [centre, setCentre] = useState<[number, number] | null>(null);
  const [name, setName] = useState("");
  const [crop, setCrop] = useState("tomato");
  const [season, setSeason] = useState<"dry" | "rainy">("dry");
  const [planted, setPlanted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seasons = useMemo(() => config?.crops.find((c) => c.key === crop)?.seasons ?? ["dry", "rainy"], [config, crop]);
  const ready = mode === "draw" ? points.length >= 3 : pin !== null && Number(size) > 0;

  const tap = (point: [number, number]) => (mode === "draw" ? setPoints((p) => [...p, point]) : setPin(point));
  const movePoint = (index: number, point: [number, number]) =>
    mode === "draw" ? setPoints((p) => p.map((q, i) => (i === index ? point : q))) : setPin(point);
  const undo = () => (mode === "draw" ? setPoints((p) => p.slice(0, -1)) : setPin(null));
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

    try {
      const shape = mode === "draw"
        ? { boundary: { type: "Polygon", coordinates: [[...points, points[0]]] } }
        : { pin: { lon: pin![0], lat: pin![1], hectares: Number(size) } };
      const field = await api.createField({ name, crop, season, planted_on: planted || null, ...shape });
      router.push(`/scan/?field=${field.id}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const round = "flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-sm";

  return (
    <form onSubmit={submit} className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <div className="relative h-[46dvh] min-h-72">
        <MapView drawing={mode === "draw" ? points : pin ? [pin] : []} onTap={tap} onMovePoint={movePoint} center={centre} />
        <div className="absolute inset-x-4 top-4 flex justify-between">
          <Link href="/fields/" aria-label={t("back")} className={round}><BackIcon /></Link>
          <div className="flex gap-2">
            <button type="button" className={round} aria-label={t("undo")} onClick={undo}><UndoIcon /></button>
            <button type="button" className={round} aria-label={t("myLocation")} onClick={locate}><LocateIcon /></button>
          </div>
        </div>
        <div className="absolute inset-x-4 bottom-4 flex gap-1 rounded-2xl bg-white p-1">
          <button type="button" className="seg" aria-pressed={mode === "draw"} onClick={() => setMode("draw")}>{t("drawOutline")}</button>
          <button type="button" className="seg" aria-pressed={mode === "pin"} onClick={() => setMode("pin")}>{t("dropPin")}</button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-6">
        <span className="text-sm text-muted">{mode === "draw" ? t("drawHint") : t("pinHint")}</span>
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
        <button className="btn mt-auto" disabled={!ready || busy}>{t("saveField")}</button>
      </div>
    </form>
  );
}
