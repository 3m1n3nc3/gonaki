"use client";

import Link from "next/link";
import { useHealthLabel, overallColour } from "@/components/Health";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { day, naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { History } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const W = 340;
const H = 170;
const PAD = 24;

/** Field health against the crop's typical curve over the season. */
function SeasonChart({ history, typicalLabel, fieldLabel }: { history: History; typicalLabel: string; fieldLabel: string }) {
  const points = history.scans.filter((s) => s.mean_ndvi !== null);
  const times = [...history.typical.map(([d]) => Date.parse(d)), ...points.map((p) => Date.parse(p.date))];
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const x = (date: string) => PAD + ((Date.parse(date) - t0) / Math.max(t1 - t0, 1)) * (W - PAD * 2);
  const y = (ndvi: number) => H - PAD - Math.max(0, Math.min(ndvi, 1)) * (H - PAD * 2);
  const typical = history.typical.map(([d, v]) => `${x(d)},${y(v)}`).join(" ");
  const field = points.map((p) => `${x(p.date)},${y(p.mean_ndvi!)}`).join(" ");

  return (
    <div className="panel">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${fieldLabel} / ${typicalLabel}`}>
        {[0.25, 0.5, 0.75].map((v) => <line key={v} x1={PAD} x2={W - PAD} y1={y(v)} y2={y(v)} stroke="#EEF1EE" />)}
        <polyline points={typical} fill="none" stroke="#A9B8AD" strokeWidth={2} strokeDasharray="5 4" />
        <polyline points={field} fill="none" stroke="#1D5C3A" strokeWidth={3} />
        {points.map((p) => <circle key={p.scan_id} cx={x(p.date)} cy={y(p.mean_ndvi!)} r={5} fill={overallColour(p.overall).fill} stroke="#fff" strokeWidth={2} />)}
      </svg>
      <div className="flex gap-4 text-xs font-semibold text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-brand" />{fieldLabel}</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-[#A9B8AD]" />{typicalLabel}</span>
      </div>
    </div>
  );
}

export default function HistoryPage() {
  useSignedIn();
  const { t, lang } = useLang();
  const { config } = useApp();
  const healthLabel = useHealthLabel();
  const fieldId = useQueryInt("field");
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const history = useLoad(fieldId ? () => api.history(fieldId) : null, [fieldId]);
  const crop = config?.crops.find((c) => c.key === field.data?.crop);
  const cropName = crop ? (lang === "ha" ? crop.name_ha : crop.name) : "";
  const done = history.data?.scans.filter((s) => s.status === "done") ?? [];

  return (
    <Screen back={fieldId ? `/map/?field=${fieldId}` : "/fields/"} title={t("seasonSoFar")}
      subtitle={field.data && `${field.data.name} · ${t("week")} ${field.data.growth.week}/${field.data.growth.total_weeks}`}>
      <ErrorNote message={field.error ?? history.error} />
      {!history.data && !history.error && <Loading />}

      {history.data && field.data && (
        <>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              [t("scans"), String(done.length)],
              [t("spent"), naira(history.data.spent_ngn)],
              [t("nextScan"), field.data.next_auto_scan_on ? day(field.data.next_auto_scan_on) : "–"],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5 rounded-[22px] bg-white p-3">
                <span className="text-xs font-semibold text-muted">{label}</span>
                <span className="text-lg font-extrabold">{value}</span>
              </div>
            ))}
          </div>

          <span className="eyebrow">{t("healthByWeek")}</span>
          <SeasonChart history={history.data} fieldLabel={t("wholeField")} typicalLabel={t("typical", { c: cropName })} />

          <span className="eyebrow">{t("scans")}</span>
          <div className="flex flex-col gap-2">
            {[...history.data.scans].reverse().map((s) => {
              const row = (
                <>
                  <span className="size-3 flex-none rounded-sm" style={{ background: s.status === "done" ? overallColour(s.overall).fill : "#C9D1CB" }} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">
                      {day(s.date)} · {s.status === "done" ? healthLabel(s.overall) : t("notCharged")}
                    </span>
                    <span className="text-[13px] text-muted">{s.trigger === "auto" ? t("autoScan") : t("newScan")}</span>
                  </span>
                  <span className="font-semibold">{naira(s.status === "done" ? s.price_ngn : 0)}</span>
                </>
              );

              return s.status === "done"
                ? <Link key={s.scan_id} href={`/report/?scan=${s.scan_id}`} className="flex items-center gap-3 rounded-[22px] bg-white p-3.5 text-ink no-underline">{row}</Link>
                : <div key={s.scan_id} className="flex items-center gap-3 rounded-[22px] bg-white/60 p-3.5 text-muted">{row}</div>;
            })}
          </div>

          {field.data.is_owner && (
            <div className="flex flex-col gap-3">
              <Link className="btn-ghost" href={`/auto/?field=${fieldId}`}>{t("automaticScans")}</Link>
              <Link className="btn-ghost" href={`/caretakers/?field=${fieldId}`}>{t("caretakers")}</Link>
            </div>
          )}
        </>
      )}
    </Screen>
  );
}
