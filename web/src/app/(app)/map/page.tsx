"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useHealthLabel } from "@/components/Health";
import { MapView, type Ring } from "@/components/MapView";
import { ErrorNote } from "@/components/Screen";
import { TabBar } from "@/components/TabBar";
import { BackIcon, ChartIcon, EditIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Scan } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const LEGEND = [["#3E9A57", "legendHealthy"], ["#E3B53C", "legendWeakening"], ["#A8321F", "legendStressed"]] as const;

export default function HealthMap() {
  useSignedIn();
  const { t, lang } = useLang();
  const healthLabel = useHealthLabel();
  const queryField = useQueryInt("field");
  const queryScan = useQueryInt("scan");
  const fields = useLoad(queryField === null ? () => api.fields() : null, [queryField]);
  const fieldId = queryField ?? fields.data?.items[0]?.id ?? null;
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const scans = useLoad(fieldId ? () => api.scans(fieldId) : null, [fieldId]);
  const [picked, setPicked] = useState<number | null>(null);
  const [showChange, setShowChange] = useState(false);

  const done = useMemo(() => (scans.data?.items ?? []).filter((s) => s.status === "done").slice(0, 4), [scans.data]);
  const scan: Scan | undefined = done.find((s) => s.id === (picked ?? queryScan)) ?? done[0];
  const outline = field.data?.boundary.coordinates[0] as Ring | undefined;
  const imagePath = showChange && scan?.change_url ? scan.change_url : scan?.health_url;
  const overlay = scan?.image_corners && imagePath ? { url: api.imageUrl(imagePath), corners: scan.image_corners } : null;

  useEffect(() => setShowChange(false), [scan?.id]);

  const summary = scan?.summary;
  const detail = summary
    ? [
        summary.stressed_ha ? `${summary.stressed_ha.toFixed(1)} ha ${t("legendStressed").toLowerCase()}` : null,
        summary.weakening_ha ? `${summary.weakening_ha.toFixed(1)} ha ${t("legendWeakening").toLowerCase()}` : null,
        `${summary.healthy_ha.toFixed(1)} ha ${t("legendHealthy").toLowerCase()}`,
      ].filter(Boolean).join(" · ")
    : null;
  const round = "flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-sm";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <div className="relative h-[58dvh] min-h-80">
        <MapView outline={outline} overlay={overlay} fitKey={fieldId ?? undefined} />
        <div className="absolute inset-x-4 top-4 flex justify-between">
          <Link href="/fields/" aria-label={t("back")} className={round}><BackIcon /></Link>
          <div className="flex gap-2">
            {field.data?.is_owner && <Link href={`/fields/edit/?field=${fieldId}`} aria-label={t("editField")} className={round}><EditIcon /></Link>}
            {fieldId && <Link href={`/history/?field=${fieldId}`} aria-label={t("seasonSoFar")} className={round}><ChartIcon /></Link>}
          </div>
        </div>
        <div className="absolute top-[72px] left-4 flex flex-wrap gap-x-3 gap-y-1 rounded-xl bg-white/95 px-3 py-2 text-xs font-semibold">
          {LEGEND.map(([colour, key]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: showChange && key !== "legendStressed" ? "transparent" : colour }} />
              {showChange && key === "legendStressed" ? t("legendChanged") : t(key)}
            </span>
          ))}
        </div>
      </div>

      <main className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-6">
        <ErrorNote message={fields.error ?? field.error ?? scans.error} />
        {field.data && <h1 className="m-0 text-xl font-extrabold">{field.data.name}</h1>}

        {done.length > 0 && (
          <div role="group" aria-label="Scan date" className="flex gap-1 rounded-2xl bg-white p-1">
            {done.map((s) => (
              <button key={s.id} className="seg" aria-pressed={s.id === scan?.id} onClick={() => setPicked(s.id)}>{day(s.acquired_at)}</button>
            ))}
          </div>
        )}

        {scan && summary ? (
          <div className="flex flex-col gap-1">
            <span className="text-lg font-bold">{healthLabel(summary.overall, summary.stressed_patch ?? summary.weakened_patch)}</span>
            <span className="text-sm text-muted">{detail}</span>
            {scan.growth && <span className="text-sm text-muted">{lang === "ha" ? scan.growth.label_ha : scan.growth.label_en}</span>}
          </div>
        ) : (
          scans.data && <p className="m-0 text-muted">{t("noScanYet")}</p>
        )}

        <div className="mt-auto flex flex-col gap-3">
          {scan?.change_url && (
            <button className="btn-ghost" onClick={() => setShowChange((v) => !v)}>
              {showChange ? t("showHealth") : t("showChange")}
            </button>
          )}
          {scan && <Link className="btn" href={`/report/?scan=${scan.id}`}>{t("readReport")}</Link>}
          {fieldId && <Link className={scan ? "btn-ghost" : "btn"} href={`/scan/?field=${fieldId}`}>{t("newScan")}</Link>}
        </div>
      </main>
      <TabBar />
    </div>
  );
}
