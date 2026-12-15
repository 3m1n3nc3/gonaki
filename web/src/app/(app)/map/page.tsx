"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { HealthSplit, overallColour, useHealthLabel } from "@/components/Health";
import { MapView, type Ring } from "@/components/MapView";
import { ErrorNote } from "@/components/Screen";
import { TAB_BAR_SPACE, TabBar } from "@/components/TabBar";
import { ArrowIcon, BackIcon, BoltIcon, ChartIcon, EditIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { day, hectares } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Scan } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const LEGEND = [[overallColour("healthy").fill, "legendHealthy"], [overallColour("weakening").fill, "legendWeakening"], [overallColour("stressed").fill, "legendStressed"]] as const;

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
  const stats = summary
    ? LEGEND.map(([colour, key], i) => [[summary.healthy_ha, summary.weakening_ha, summary.stressed_ha][i], key, colour] as const)
    : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <div className="relative h-[46dvh] min-h-72 [&_.maplibregl-ctrl-bottom-right]:mb-8">
        <MapView outline={outline} overlay={overlay} fitKey={fieldId ?? undefined} />
        <div className="absolute inset-x-4 top-4 flex justify-between">
          <Link href="/fields/" aria-label={t("back")} className="round bg-white/90 shadow-sm backdrop-blur"><BackIcon /></Link>
          <div className="flex gap-2">
            {field.data?.is_owner && (
              <Link href={`/fields/edit/?field=${fieldId}`} aria-label={t("editField")} className="round bg-white/90 shadow-sm backdrop-blur"><EditIcon size={18} /></Link>
            )}
            {fieldId && (
              <Link href={`/history/?field=${fieldId}`} aria-label={t("seasonSoFar")} className="round bg-white/90 shadow-sm backdrop-blur"><ChartIcon size={18} /></Link>
            )}
          </div>
        </div>
        <div className="absolute top-[72px] left-4 flex flex-wrap gap-x-3 gap-y-1 rounded-full bg-ink/60 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
          {LEGEND.map(([colour, key]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: showChange && key !== "legendStressed" ? "transparent" : colour }} />
              {showChange && key === "legendStressed" ? t("legendChanged") : t(key)}
            </span>
          ))}
        </div>
      </div>

      <main className={`relative z-10 -mt-7 flex flex-1 flex-col gap-3.5 rounded-t-[28px] bg-page px-5 pt-2.5 ${TAB_BAR_SPACE} shadow-[0_-10px_30px_rgb(0_0_0/0.18)]`}>
        <span className="h-[5px] w-10 self-center rounded-full bg-[#CDD4CB]" aria-hidden="true" />
        <ErrorNote message={fields.error ?? field.error ?? scans.error} />

        {field.data && (
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="m-0 truncate text-[22px] font-extrabold">{field.data.name}</h1>
            <span className="text-[13px] text-muted">
              {hectares(field.data.hectares)}
              {scan?.growth && ` · ${lang === "ha" ? scan.growth.label_ha : scan.growth.label_en} · ${t("week")} ${scan.growth.week}`}
            </span>
          </div>
        )}

        {done.length > 0 && (
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none]">
            <div role="group" aria-label="Scan date" className="flex gap-2">
              {done.map((s) => (
                <button key={s.id} className="chip" aria-pressed={s.id === scan?.id} onClick={() => setPicked(s.id)}>{day(s.acquired_at)}</button>
              ))}
            </div>
            {fieldId && (
              <Link href={`/scan/?field=${fieldId}`} className="chip ml-auto bg-brand-soft font-bold text-brand">
                <BoltIcon size={14} />
                {t("newScan")}
              </Link>
            )}
          </div>
        )}

        {scan && summary && stats ? (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-bold">{healthLabel(summary.overall, summary.stressed_patch ?? summary.weakened_patch)}</span>
              <HealthSplit healthy={summary.healthy_ha} weakening={summary.weakening_ha} stressed={summary.stressed_ha} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {stats.map(([ha, key, colour]) => (
                <div key={key} className="flex flex-col gap-1 rounded-[22px] bg-white p-3">
                  <span className="text-[22px] font-extrabold tracking-tight">
                    {ha.toFixed(1)}<span className="text-[13px] font-semibold text-muted"> ha</span>
                  </span>
                  <span className="flex items-start gap-1.5 text-xs leading-tight font-semibold text-muted">
                    <span className="mt-[3px] size-2 flex-none rounded-full" style={{ background: colour }} />
                    {t(key)}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          scans.data && <p className="m-0 text-muted">{t("noScanYet")}</p>
        )}

        <div className="mt-auto flex flex-col gap-3 pt-1">
          {scan?.change_url && (
            <button className="btn-ghost" onClick={() => setShowChange((v) => !v)}>
              {showChange ? t("showHealth") : t("showChange")}
            </button>
          )}
          {scan && (
            <Link className="btn justify-between pr-2 pl-6" href={`/report/?scan=${scan.id}`}>
              {t("readReport")}
              <span className="flex size-10 items-center justify-center rounded-full bg-white/15"><ArrowIcon size={18} /></span>
            </Link>
          )}
          {!scan && scans.data && fieldId && <Link className="btn" href={`/scan/?field=${fieldId}`}>{t("newScan")}</Link>}
        </div>
      </main>
      <TabBar />
    </div>
  );
}
