"use client";

import Link from "next/link";
import { useState } from "react";
import { FieldHero } from "@/components/Health";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { BoltIcon, CheckIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { PaymentResult } from "@/lib/fiber/node";
import { day, hectares, naira, seconds } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Scan } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";
import { errorText, sleep } from "@/lib/util";

type Step = "quote" | "paying" | "confirming" | "processing" | "done";

const ACTIVE: Scan["status"][] = ["queued", "processing", "awaiting_payment"];
const POLL_MS = 2000;

export default function ScanQuote() {
  useSignedIn();
  const { t, lang } = useLang();
  const { fiber, channel, toNaira, refreshChannel, fiberError } = useApp();
  const fieldId = useQueryInt("field");
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const quote = useLoad(fieldId ? () => api.quote(fieldId) : null, [fieldId]);
  const [step, setStep] = useState<Step>("quote");
  const [scan, setScan] = useState<Scan | null>(null);
  const [paidMs, setPaidMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const balance = channel?.ready ? toNaira(channel.localCkb) : 0;
  const price = quote.data?.price_ngn ?? 0;
  const canPay = Boolean(fiber && channel?.ready && balance >= price && quote.data?.available);

  /** Follows a paid scan until it finishes. Once money has left the channel the page never offers to pay again. */
  const follow = async (paid: Scan, paymentId: number, ms: number) => {
    setStep("confirming");
    const payment = await api.confirmSent(paymentId, ms);
    if (payment?.status !== "paid") setError(t("paymentBeingChecked"));

    setStep("processing");
    let current = paid;
    while (ACTIVE.includes(current.status)) {
      await sleep(POLL_MS);
      current = await api.scan(current.id).catch(() => current);
    }

    setError(null);
    setScan(current);
    setStep("done");
    refreshChannel();
  };

  const pay = async () => {
    setError(null);
    setStep("paying");

    let current: Scan;
    let result: PaymentResult;
    try {
      current = await api.buyScan(fieldId!);
      if (current.status === "no_clear_image" || !current.payment?.request) {
        setScan(current);
        setStep("done");
        return;
      }

      result = await fiber!.payInvoice(current.payment.request);
      if (result.status === "Failed") throw new Error(result.error ?? t("paymentNotThrough"));
    } catch (e) {
      setError(errorText(e));
      setStep("quote");
      return;
    }

    setPaidMs(result.ms);
    await follow(current, current.payment!.id, result.ms);
  };

  const steps: [Step, string][] = [["paying", t("paying")], ["confirming", t("confirming")], ["processing", t("processing")]];
  const order: Step[] = ["quote", "paying", "confirming", "processing", "done"];

  return (
    <Screen title={t("newScan")} back={fieldId ? `/map/?field=${fieldId}` : "/fields/"}>
      {(!field.data || !quote.data) && !field.error && !quote.error && <Loading />}
      <ErrorNote message={field.error ?? quote.error} />

      {field.data && (
        <div className="flex items-center gap-3.5 rounded-[22px] bg-white p-3.5">
          <span className="size-16 flex-none overflow-hidden rounded-2xl"><FieldHero field={field.data} width={128} height={128} /></span>
          <div className="flex flex-col">
            <span className="text-[17px] font-bold">{field.data.name}</span>
            <span className="text-[13px] text-muted">
              {hectares(field.data.hectares)} · {lang === "ha" ? field.data.growth.label_ha : field.data.growth.label_en}
            </span>
          </div>
        </div>
      )}

      {quote.data && (
        <div className={`flex flex-col gap-0.5 rounded-2xl p-3.5 ${quote.data.available ? "bg-healthy-soft text-[#1A4D2C]" : "bg-weakening-soft text-[#4A2F05]"}`}>
          {quote.data.available ? (
            <>
              <span className="text-[15px] font-bold">{t("clearImageFrom", { d: day(quote.data.scene_date) })}</span>
              <span className="text-[13px]">Sentinel-2 · {t("cloudOver", { p: quote.data.cloud_percent ?? 0 })}</span>
            </>
          ) : (
            <span className="text-[15px] font-semibold">{t("noClearImage")}</span>
          )}
        </div>
      )}

      {quote.data?.available && step === "quote" && field.data && (
        <>
          <div className="panel text-[15px]">
            <div className="flex justify-between"><span>{hectares(field.data.hectares)}</span><span className="font-semibold">{naira(price)}</span></div>
            <div className="flex justify-between text-muted"><span>{t("aiIncluded")}</span><span>{t("included")}</span></div>
            <div className="h-px bg-line" />
            <div className="flex justify-between text-lg font-extrabold"><span>{t("total")}</span><span>{naira(price)}</span></div>
            <div className="flex justify-between text-sm text-muted">
              <span>{t("channelWithGonaki")}</span><span>{naira(balance)}</span>
            </div>
          </div>
          <p className="m-0 text-[13px] text-muted">{t("notChargedNote")}</p>
        </>
      )}

      {step !== "quote" && (
        <div role="status" className="panel">
          {steps.map(([key, label], i) => {
            const done = order.indexOf(step) > order.indexOf(key);
            const active = step === key;

            return (
              <div key={key} className={`flex items-center gap-3 text-[15px] ${done || active ? "text-ink" : "text-muted"}`}>
                <span className={`flex size-7 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-brand text-white" : "bg-page"}`}>
                  {done ? <CheckIcon size={16} /> : i + 1}
                </span>
                <span className={active ? "font-semibold" : ""}>{label}</span>
              </div>
            );
          })}
          {paidMs !== null && (
            <span className="flex items-center gap-2 text-sm font-semibold text-brand">
              <BoltIcon size={16} />{t("paidIn", { a: naira(price), s: seconds(paidMs) })}
            </span>
          )}
        </div>
      )}

      <ErrorNote message={error ?? fiberError} />

      <div className="mt-auto flex flex-col gap-3">
        {step === "quote" && quote.data?.available && (
          canPay ? (
            <button className="btn" onClick={pay}><BoltIcon size={20} />{t("payAndScan", { a: naira(price) })}</button>
          ) : (
            <Link className="btn" href="/topup/">{fiber ? t("addMoney") : t("loading")}</Link>
          )
        )}
        {step === "quote" && field.data?.is_owner && (
          <Link className="btn-ghost" href={`/auto/?field=${fieldId}`}>{t("scanAutomatically")}</Link>
        )}
        {step === "done" && scan && (
          scan.status === "done"
            ? <Link className="btn" href={`/map/?field=${fieldId}&scan=${scan.id}`}>{t("seeMap")}</Link>
            : <p className="m-0 rounded-xl bg-weakening-soft p-3.5 text-[15px]">{t("noClearImage")}</p>
        )}
      </div>
    </Screen>
  );
}
