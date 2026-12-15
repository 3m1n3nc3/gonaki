"use client";

import { useEffect, useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { hectares, naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { useAction } from "@/lib/useAction";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const FREQUENCIES = [5, 10, 15];

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onToggle}
      className={`relative h-8 w-14 flex-none rounded-full transition ${on ? "bg-brand" : "bg-[#C9D1CB]"}`}>
      <span className={`absolute top-1 size-6 rounded-full bg-white transition-all ${on ? "left-7" : "left-1"}`} />
    </button>
  );
}

export default function AutoScan() {
  useSignedIn();
  const { t } = useLang();
  const { fiber, channel, toNaira, refreshChannel } = useApp();
  const fieldId = useQueryInt("field");
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const quote = useLoad(fieldId ? () => api.quote(fieldId) : null, [fieldId]);
  const budget = useLoad(fieldId ? () => api.budget(fieldId) : null, [fieldId]);
  const [days, setDays] = useState(5);
  const [cap, setCap] = useState(0);
  const [sent, setSent] = useState(false);
  const { busy, error, note, setNote, run } = useAction();

  const price = quote.data?.price_ngn ?? 300;
  const active = budget.data?.status === "active" ? budget.data : null;
  const channelNaira = channel?.ready ? toNaira(channel.localCkb) : 0;

  useEffect(() => {
    if (budget.data?.status !== "awaiting_funding") setSent(false);
  }, [budget.data]);

  useEffect(() => {
    if (field.data) setDays(field.data.auto_scan_days);
  }, [field.data]);

  useEffect(() => {
    if (!cap && quote.data) setCap(quote.data.price_ngn * 6);
  }, [quote.data, cap]);

  const start = () => run(async () => {
    const created = await api.startBudget(fieldId!, cap, days);
    const request = created.funding_payment?.request;
    if (!fiber) throw new Error(t("startingWallet"));
    if (!request) throw new Error(t("paymentNotThrough"));

    const result = await fiber.payInvoice(request);
    if (result.status === "Failed") throw new Error(result.error ?? t("paymentNotThrough"));

    setSent(true);
    const payment = await api.confirmSent(created.funding_payment!.id, result.ms);
    await Promise.all([budget.reload(), field.reload(), refreshChannel()]);
    if (payment?.status === "paid") setSent(false);
    else setNote(t("paymentBeingChecked"));
  });

  const stop = () => run(async () => {
    const refund = await api.stopBudget(fieldId!);
    await Promise.all([budget.reload(), field.reload()]);
    if (refund) setNote(t("refundSent", { a: naira(refund.amount_ngn) }));
  });

  const saveField = (body: object) => run(async () => {
    field.setData(await api.updateField(fieldId!, body));
    setNote(t("saved"));
  });

  return (
    <Screen back={fieldId ? `/map/?field=${fieldId}` : "/fields/"} title={t("automaticScans")}
      subtitle={field.data && `${field.data.name} · ${hectares(field.data.hectares)} · ${t("perScan", { a: naira(price) })}`}>
      <ErrorNote message={field.error ?? budget.error} />
      {(!field.data || !budget.loaded) && !field.error && <Loading />}

      {field.data && (
        <>
          <div className="panel">
            <span className="font-bold">{t("howOften")}</span>
            <div className="flex gap-1 rounded-full bg-page p-1">
              {FREQUENCIES.map((n) => (
                <button key={n} className="seg" aria-pressed={days === n}
                  onClick={() => (active ? (setDays(n), saveField({ auto_scan_days: n })) : setDays(n))}>
                  {t("everyNDays", { n })}
                </button>
              ))}
            </div>
            <span className="text-[13px] text-muted">{t("passesNote")}</span>
          </div>

          <div className="panel">
            <span className="flex flex-col">
              <span className="font-bold">{t("seasonBudget")}</span>
              <span className="text-[13px] text-muted">{t("budgetNote")}</span>
            </span>
            {active ? (
              <>
                <span className="text-2xl font-extrabold">{t("budgetLeft", { a: naira(active.balance_ngn), b: naira(active.cap_ngn) })}</span>
                <div className="h-2 overflow-hidden rounded-full bg-page">
                  <div className="h-full bg-brand" style={{ width: `${Math.round((active.balance_ngn / active.cap_ngn) * 100)}%` }} />
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between">
                <button className="flex size-12 items-center justify-center rounded-full bg-page text-2xl font-bold" aria-label={t("less")}
                  onClick={() => setCap((c) => Math.max(price, c - price))}>−</button>
                <span className="flex flex-col items-center">
                  <span className="text-2xl font-extrabold">{naira(cap)}</span>
                  <span className="text-[13px] text-muted">{t("aboutScans", { n: Math.floor(cap / price) })}</span>
                </span>
                <button className="flex size-12 items-center justify-center rounded-full bg-page text-2xl font-bold" aria-label={t("more")}
                  onClick={() => setCap((c) => Math.min(c + price, Math.max(channelNaira, price)))}>+</button>
              </div>
            )}
          </div>

          <div className="panel flex-row items-center justify-between">
            <span className="flex flex-col">
              <span className="font-bold">{t("onlyOnChange")}</span>
              <span className="text-[13px] text-muted">{t("noMessageSame")}</span>
            </span>
            <Switch on={field.data.alert_on_change_only} label={t("onlyOnChange")}
              onToggle={() => saveField({ alert_on_change_only: !field.data!.alert_on_change_only })} />
          </div>

          <ErrorNote message={error} />
          {note && <p role="status" className="m-0 rounded-xl bg-healthy-soft px-3.5 py-3 text-sm text-[#1A4D2C]">{note}</p>}

          <div className="mt-auto flex flex-col gap-3">
            {active ? (
              <button className="btn-ghost" disabled={busy} onClick={stop}>{t("stopAutoScans")}</button>
            ) : sent ? (
              <button className="btn-ghost" disabled={busy} onClick={() => run(budget.reload)}>{t("checkAgain")}</button>
            ) : (
              <button className="btn" disabled={busy || !fiber || !channel?.ready || cap > channelNaira} onClick={start}>
                {t("startAutoScans", { a: naira(cap) })}
              </button>
            )}
          </div>
        </>
      )}
    </Screen>
  );
}
