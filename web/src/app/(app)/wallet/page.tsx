"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { BoltIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { ckb, dayTime, naira, seconds } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang, type StringKey } from "@/lib/i18n";
import type { Payment } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { usePaged } from "@/lib/useLoad";
import { PAYMENT_TONE } from "@/lib/util";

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

  return (
    <Screen tabs title={t("wallet")} subtitle={user?.phone}>
      <div className="flex flex-col gap-2 rounded-2xl bg-brand p-5 text-white">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold opacity-80">
          <BoltIcon size={14} />
          {t("channelWithGonaki")}
        </span>
        <span className="text-4xl font-extrabold">{channel?.ready ? naira(toNaira(channel.localCkb)) : "₦0"}</span>
        <span className="text-[13px] opacity-80">
          {channel ? `${ckb(channel.localCkb)} · ${channel.ready ? t("channelOpen") : channel.opening ? t("channelOpening") : t("channelClosing")}` : fiberError ?? (fiber ? t("noChannel") : t("startingWallet"))}
        </span>
      </div>

      <div className="flex gap-3">
        <Link href="/topup/" className="btn flex-1">{t("addMoney")}</Link>
        {channel?.ready && (
          <button className="btn-ghost flex-1 min-h-14" disabled={busy} onClick={close}>{confirmClose ? t("tapToConfirmClose") : t("closeChannel")}</button>
        )}
      </div>
      <ErrorNote message={error} />
      {note && <p role="status" className="m-0 rounded-xl bg-healthy-soft px-3.5 py-3 text-sm text-[#1A4D2C]">{note}</p>}

      <h2 className="m-0 mt-1 text-[15px] font-bold">{t("payments")}</h2>
      <ErrorNote message={payments.error} />
      {!payments.data && !payments.error && <Loading />}
      {payments.data?.items.length === 0 && <p className="m-0 text-sm text-muted">{t("noPayments")}</p>}

      <div className="flex flex-col gap-2">
        {payments.data?.items.map((p) => (
          <div key={p.id} className="flex items-center gap-3 rounded-2xl bg-white p-3.5">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{t(PURPOSE[p.purpose])}</span>
              <span className="text-[13px] text-muted">
                {dayTime(p.settled_at ?? p.created_at)}
                {p.settle_ms != null && ` · ${seconds(p.settle_ms)}`}
                <span className={PAYMENT_TONE[p.status] ?? ""}> · {t(`status_${p.status}` as StringKey)}</span>
              </span>
            </span>
            <span className={`font-bold ${p.direction === "out" ? "text-healthy" : ""}`}>
              {p.direction === "out" ? "+" : "−"}{naira(p.amount_ngn)}
            </span>
          </div>
        ))}
      </div>
      {payments.data?.next_before_id && <button className="btn-ghost" onClick={payments.more}>{t("showMore")}</button>}

      <button className="btn-ghost mt-2 text-stressed" onClick={signOut}>{t("signOut")}</button>
    </Screen>
  );
}
