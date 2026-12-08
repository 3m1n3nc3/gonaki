"use client";

import Link from "next/link";
import { HealthPill, FieldThumb } from "@/components/Health";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { BoltIcon, PlusIcon, WarnIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { day, hectares, naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { useLoad, usePaged } from "@/lib/useLoad";

export default function Fields() {
  useSignedIn();
  const { t, lang } = useLang();
  const { user, channel, toNaira } = useApp();
  const fields = usePaged((beforeId) => api.fields(beforeId), []);
  const alerts = useLoad(() => api.alerts(), []);
  const alert = alerts.data?.items[0];

  const actions = (
    <>
      {user?.is_admin && (
        <Link href="/admin/" className="flex min-h-11 flex-none items-center rounded-full bg-brand px-3 text-sm font-bold text-white no-underline">
          {t("adminView")}
        </Link>
      )}
      <Link href="/wallet/" aria-label={t("wallet")}
        className="flex min-h-11 flex-none items-center gap-1.5 rounded-full bg-white px-3.5 text-[15px] font-bold text-ink no-underline">
        <BoltIcon size={16} className="text-brand" />
        {channel?.ready ? naira(toNaira(channel.localCkb)) : "₦0"}
      </Link>
    </>
  );

  return (
    <Screen tabs title={t("myFields")} subtitle={user?.name ? `${t("hello")}, ${user.name}` : undefined} actions={actions}>
      {alert && (
        <Link href={`/alerts/#alert-${alert.id}`}
          className="flex items-start gap-3 rounded-2xl bg-weakening-soft p-3.5 text-[#4A2F05] no-underline">
          <WarnIcon className="mt-0.5 flex-none text-[#8A4B06]" />
          <span className="flex flex-col gap-0.5">
            <span className="text-[15px] font-bold">
              {alert.likely_pest ? (lang === "ha" ? alert.likely_pest.name_ha : alert.likely_pest.name) : t("outbreakAlert")}
            </span>
            <span className="text-[13px] leading-snug">{alert.summary}</span>
          </span>
        </Link>
      )}

      <ErrorNote message={fields.error} />
      {!fields.data && !fields.error && <Loading />}

      {fields.data?.items.map((field) => (
        <Link key={field.id} href={`/map/?field=${field.id}`} className="flex gap-3.5 rounded-[18px] bg-white p-3.5 text-ink no-underline">
          <FieldThumb field={field} />
          <span className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[17px] font-bold">{field.name}</span>
            <span className="text-[13px] text-muted">
              {hectares(field.hectares)} · {lang === "ha" ? field.growth.label_ha : field.growth.label_en} · {t("week")} {field.growth.week}
            </span>
            {field.latest_scan
              ? <HealthPill overall={field.latest_scan.overall} patch={field.latest_scan.stressed_patch} />
              : <span className="text-[13px] text-muted">{t("noScanYet")}</span>}
            <span className="text-xs text-muted">
              {field.latest_scan && `${t("lastScan")} ${day(field.latest_scan.acquired_at)}`}
              {field.auto_scan && ` · ${t("autoEvery", { n: field.auto_scan_days })}`}
            </span>
          </span>
        </Link>
      ))}

      {fields.data?.next_before_id && <button className="btn-ghost" onClick={fields.more}>{t("showMore")}</button>}

      <Link href="/fields/new/"
        className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-white/60 text-[15px] font-bold no-underline">
        <PlusIcon size={20} />
        {t("addField")}
      </Link>
    </Screen>
  );
}
