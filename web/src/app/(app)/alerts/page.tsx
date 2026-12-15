"use client";

import Link from "next/link";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { WarnIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { day } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { usePaged } from "@/lib/useLoad";

export default function Alerts() {
  useSignedIn();
  const { t, lang } = useLang();
  const { config } = useApp();
  const alerts = usePaged((beforeId) => api.alerts(beforeId), []);

  const cropName = (key: string) => {
    const crop = config?.crops.find((c) => c.key === key);

    return crop ? (lang === "ha" ? crop.name_ha : crop.name) : key;
  };

  return (
    <Screen tabs title={t("alerts")}>
      <ErrorNote message={alerts.error} />
      {!alerts.data && !alerts.error && <Loading />}
      {alerts.data?.items.length === 0 && <p className="m-0 text-sm text-muted">{t("noAlerts")}</p>}

      {alerts.data?.items.map((alert) => {
        const pest = alert.likely_pest;
        const myField = alert.my_field_ids[0];

        return (
          <article key={alert.id} id={`alert-${alert.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-[22px] bg-white p-4">
            <span className="pill bg-weakening-soft text-[#8A4B06]">
              <WarnIcon size={14} />
              {t("outbreakAlert")} · {day(alert.created_at)}
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-lg font-extrabold">{pest ? (lang === "ha" ? pest.name_ha : pest.name) : cropName(alert.crop)}</span>
              <span className="text-[13px] text-muted">
                {t("fieldsWeakened", { n: alert.fields_weakened, m: alert.fields_total, c: cropName(alert.crop), k: Math.round(alert.radius_km) })}
              </span>
            </span>
            {alert.summary && <p className="m-0 text-[15px] leading-relaxed">{alert.summary}</p>}
            {pest && (
              <div className="flex flex-col gap-1 rounded-xl bg-page p-3 text-sm">
                <span><b>{t("signs")}:</b> {pest.signs}</span>
                <span><b>{t("whatToCheck")}:</b> {pest.checks}</span>
              </div>
            )}
            {myField && <Link href={`/scan/?field=${myField}`} className="btn">{t("scanMyField")}</Link>}
          </article>
        );
      })}

      {alerts.data?.next_before_id && <button className="btn-ghost" onClick={alerts.more}>{t("showMore")}</button>}
    </Screen>
  );
}
