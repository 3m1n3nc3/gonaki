"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FieldHero, HealthPill } from "@/components/Health";
import { ErrorNote, Loading } from "@/components/Screen";
import { TAB_BAR_SPACE, TabBar } from "@/components/TabBar";
import { BoltIcon, LeafIcon, PlusIcon, RepeatIcon, WarnIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { day, farmHour, hectares, naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang, type StringKey } from "@/lib/i18n";
import { useLoad, usePaged } from "@/lib/useLoad";

function greetingFor(hour: number): StringKey {
  if (hour < 12) return "goodMorning";
  if (hour < 17) return "goodAfternoon";

  return "goodEvening";
}

export default function Fields() {
  useSignedIn();
  const { t, lang } = useLang();
  const { user, channel, toNaira } = useApp();
  const fields = usePaged((beforeId) => api.fields(beforeId), []);
  const alerts = useLoad(() => api.alerts(), []);
  const [greeting, setGreeting] = useState<StringKey>("hello");
  const alert = alerts.data?.items[0];

  useEffect(() => setGreeting(greetingFor(farmHour())), []);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <main className={`flex flex-1 flex-col gap-[18px] px-5 pt-5 ${TAB_BAR_SPACE}`}>
        <header className="flex h-11 items-center justify-between gap-3">
          <span className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand text-white"><LeafIcon size={20} /></span>
            <span className="text-lg font-extrabold tracking-tight">Gonaki</span>
          </span>
          <span className="flex gap-2">
            {user?.is_admin && (
              <Link href="/admin/" className="flex h-10 items-center rounded-full bg-brand px-3.5 text-sm font-bold text-white no-underline">
                {t("adminView")}
              </Link>
            )}
            <Link href="/wallet/" aria-label={t("wallet")}
              className="flex h-10 items-center gap-1.5 rounded-full bg-white pr-3.5 pl-2 text-[15px] font-bold text-ink no-underline shadow-soft">
              <span className="flex size-6 items-center justify-center rounded-full bg-weakening-soft text-[#8A5A06]"><BoltIcon size={14} /></span>
              {channel?.ready ? naira(toNaira(channel.localCkb)) : "₦0"}
            </Link>
          </span>
        </header>

        <div className="flex flex-col gap-1">
          <span className="text-[15px] font-medium text-muted">{user?.name ? `${t(greeting)}, ${user.name}` : t(greeting)}</span>
          <h1 className="m-0 text-[30px] leading-[1.1] font-extrabold">{t("farmToday")}</h1>
        </div>

        {alert && (
          <Link href={`/alerts/#alert-${alert.id}`}
            className="flex items-center gap-3 rounded-[18px] bg-weakening-soft px-3.5 py-3 text-[#4A2F05] no-underline">
            <span className="flex size-9 flex-none items-center justify-center rounded-xl bg-[#F4D58C] text-[#6B4A06]"><WarnIcon size={18} /></span>
            <span className="flex min-w-0 flex-col gap-px">
              <span className="text-sm font-bold">
                {alert.likely_pest ? (lang === "ha" ? alert.likely_pest.name_ha : alert.likely_pest.name) : t("outbreakAlert")}
              </span>
              <span className="line-clamp-2 text-[13px] leading-snug">{alert.summary}</span>
            </span>
          </Link>
        )}

        <ErrorNote message={fields.error} />
        {!fields.data && !fields.error && <Loading />}

        {fields.data?.items.map((field) => (
          <Link key={field.id} href={`/map/?field=${field.id}`} className="card">
            <div className="relative h-44">
              <FieldHero field={field} />
              {field.latest_scan && (
                <HealthPill overall={field.latest_scan.overall} patch={field.latest_scan.stressed_patch} className="absolute top-3 left-3 shadow-sm" />
              )}
              <span className="absolute top-3 right-3 flex h-7 items-center rounded-full bg-brand-dark/80 px-2.5 text-xs font-bold text-white">
                <span className="first-letter:uppercase">{t("week")} {field.growth.week}</span>
              </span>
            </div>
            <span className="flex flex-col gap-2.5 px-[18px] pt-4 pb-[18px]">
              <span className="flex items-baseline justify-between gap-3">
                <span className="text-[19px] font-extrabold tracking-tight">{field.name}</span>
                <span className="flex-none text-[13px] font-semibold text-muted">{hectares(field.hectares)}</span>
              </span>
              <span className="flex items-center justify-between gap-3 text-[13px] text-muted">
                <span className="flex flex-col">
                  <span>{lang === "ha" ? field.growth.label_ha : field.growth.label_en}</span>
                  <span>{field.latest_scan ? `${t("lastScan")} ${day(field.latest_scan.acquired_at)}` : t("noScanYet")}</span>
                </span>
                {field.auto_scan && (
                  <span className="flex h-[26px] flex-none items-center gap-1 rounded-full bg-brand-soft px-2.5 text-xs font-bold text-brand">
                    <RepeatIcon size={12} strokeWidth={2.5} />
                    {t("everyNDays", { n: field.auto_scan_days })}
                  </span>
                )}
              </span>
            </span>
          </Link>
        ))}

        {fields.data?.next_before_id && <button className="btn-ghost" onClick={fields.more}>{t("showMore")}</button>}

        <Link href="/fields/new/"
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-[18px] bg-page-deep text-[15px] font-bold text-brand no-underline">
          <PlusIcon size={18} strokeWidth={2.4} />
          {t("addField")}
        </Link>
      </main>
      <TabBar />
    </div>
  );
}
