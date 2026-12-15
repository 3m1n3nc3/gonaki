"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { BoltIcon, LogoutIcon, PlusIcon, RepeatIcon, UndoIcon, UserPlusIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { ckb, dayTime, naira, seconds } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang, type StringKey } from "@/lib/i18n";
import type { Payment } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { usePaged } from "@/lib/useLoad";
import { PAYMENT_TONE } from "@/lib/util";

const PURPOSE_ICON: Record<Payment["purpose"], typeof BoltIcon> = {
  scan: BoltIcon,
  budget: RepeatIcon,
  bonus: UserPlusIcon,
  refund: UndoIcon,
};

const PURPOSE: Record<Payment["purpose"], StringKey> = {
  scan: "paidScan",
  budget: "paidBudget",
  bonus: "gotBonus",
  refund: "gotRefund",
};

export default function Wallet() {
  useSignedIn();
  const { t } = useLang();
  const { user, signOut, fiber, fiberError, channel, refreshChannel, wallet, toNaira } = useApp();
  const payments = usePaged((beforeId) => api.payments(beforeId), []);
  const [confirmClose, setConfirmClose] = useState(false);
  const { busy, error, note, setNote, run } = useAction();

  const close = () => run(async () => {
    if (!confirmClose) {
      setConfirmClose(true);
      return;
    }

    setConfirmClose(false);
    await fiber!.close(channel!.id, wallet?.lock);
    await refreshChannel();
    setNote(t("closingNote"));
  });

  const status = channel
    ? channel.ready ? t("channelOpen") : channel.opening ? t("channelOpening") : t("channelClosing")
    : fiberError ?? (fiber ? t("noChannel") : t("startingWallet"));

  return (
    <Screen tabs title={t("wallet")} subtitle={user?.phone}
      actions={<button className="round text-stressed" aria-label={t("signOut")} onClick={signOut}><LogoutIcon size={18} /></button>}>
      <div className="relative flex flex-col gap-[18px] overflow-hidden rounded-[28px] bg-brand p-5 text-white shadow-brand">
        <svg aria-hidden="true" width="300" height="220" viewBox="0 0 300 220" fill="none" stroke="#fff" strokeOpacity=".08" strokeWidth="1.5"
          className="pointer-events-none absolute -top-10 -right-16">
          <path d="M0 190 Q100 10 290 30M20 200 Q120 40 290 60M40 210 Q140 70 290 90M60 220 Q160 100 290 120M80 230 Q180 130 290 150" />
        </svg>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white/80"><BoltIcon size={14} />{t("channelWithGonaki")}</span>
          {channel && (
            <span className="flex h-[26px] items-center gap-1.5 rounded-full bg-white/12 px-2.5 text-xs font-semibold">
              <span className={`size-[7px] rounded-full ${channel.ready ? "bg-[#7FD69A]" : "bg-amber"}`} aria-hidden="true" />
              {status}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[44px] leading-none font-extrabold tracking-[-0.04em]">{channel?.ready ? naira(toNaira(channel.localCkb)) : "₦0"}</span>
          <span className="text-[13px] text-white/80">{channel ? ckb(channel.localCkb) : status}</span>
        </div>
        <div className="flex gap-2.5">
          <Link href="/topup/" className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full bg-amber text-[15px] font-bold text-brand-dark no-underline">
            <PlusIcon size={16} strokeWidth={2.6} />{t("addMoney")}
          </Link>
          {channel?.ready && (
            <button className="flex h-12 flex-1 items-center justify-center rounded-full bg-white/14 px-3 text-[15px] font-bold text-white disabled:opacity-50"
              disabled={busy} onClick={close}>
              {confirmClose ? t("tapToConfirmClose") : t("closeChannel")}
            </button>
          )}
        </div>
      </div>
      <ErrorNote message={error} />
      {note && <p role="status" className="m-0 rounded-2xl bg-healthy-soft px-4 py-3 text-sm text-[#1A4D2C]">{note}</p>}

      <h2 className="eyebrow m-0 mt-1 px-1">{t("payments")}</h2>
      <ErrorNote message={payments.error} />
      {!payments.data && !payments.error && <Loading />}
      {payments.data?.items.length === 0 && <p className="m-0 px-1 text-sm text-muted">{t("noPayments")}</p>}

      {!!payments.data?.items.length && (
        <div className="flex flex-col rounded-[22px] bg-white px-4 py-1">
          {payments.data.items.map((p) => {
            const Icon = PURPOSE_ICON[p.purpose];

            return (
              <div key={p.id} className="flex min-h-16 items-center gap-3 py-2">
                <span className={`flex size-10 flex-none items-center justify-center rounded-[14px] ${
                  p.purpose === "scan" ? "bg-weakening-soft text-[#8A5A06]" : "bg-brand-soft text-brand"}`}>
                  <Icon size={18} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold">{t(PURPOSE[p.purpose])}</span>
                  <span className="text-xs text-muted">
                    {dayTime(p.settled_at ?? p.created_at)}
                    {p.settle_ms != null && ` · ${seconds(p.settle_ms)}`}
                    <span className={PAYMENT_TONE[p.status] ?? ""}> · {t(`status_${p.status}` as StringKey)}</span>
                  </span>
                </span>
                <span className={`text-[15px] font-bold ${p.direction === "out" ? "text-healthy" : ""}`}>
                  {p.direction === "out" ? "+" : "−"}{naira(p.amount_ngn)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {payments.data?.next_before_id && <button className="btn-ghost" onClick={payments.more}>{t("showMore")}</button>}
    </Screen>
  );
}
