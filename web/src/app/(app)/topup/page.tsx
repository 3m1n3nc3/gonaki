"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorNote, Screen } from "@/components/Screen";
import { CheckIcon } from "@/components/icons";
import { useApp } from "@/lib/app";
import { ckb, naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { errorText } from "@/lib/util";

const AMOUNTS_CKB = [300, 600, 1200];
const FEE_MARGIN_CKB = 1;

type Step = "idle" | "building" | "signing" | "submitted";

export default function TopUp() {
  useSignedIn();
  const { t } = useLang();
  const { fiber, fiberError, channel, wallet, bridge, toNaira, refreshChannel } = useApp();
  const [amount, setAmount] = useState(AMOUNTS_CKB[1]);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  const balance = wallet ? Number(wallet.balance) : 0;
  const opening = channel?.opening ?? false;
  const enough = balance >= amount + FEE_MARGIN_CKB;

  const open = async () => {
    bridge!.openTab("sign");
    setError(null);
    setStep("building");
    try {
      await fiber!.openChannel(amount, wallet!, bridge!, () => setStep("signing"));
      setStep("submitted");
      await refreshChannel();
    } catch (e) {
      bridge!.dismissTab();
      setError(errorText(e));
      setStep("idle");
    }
  };

  const cancel = async () => {
    await fiber!.abandon(channel!.id);
    await refreshChannel();
  };

  if (channel?.ready) {
    return (
      <Screen back="/wallet/" title={t("addMoneyTitle")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-healthy-soft text-healthy"><CheckIcon size={32} /></span>
          <span className="text-xl font-extrabold">{t("channelOpen")}</span>
          <span className="text-3xl font-extrabold">{naira(toNaira(channel.localCkb))}</span>
          <span className="text-sm text-muted">{ckb(channel.localCkb)}</span>
        </div>
        <Link href="/fields/" className="btn">{t("goToFields")}</Link>
      </Screen>
    );
  }

  return (
    <Screen back="/wallet/" title={t("addMoneyTitle")}>
      <p className="m-0 text-[15px] leading-relaxed">{t("addMoneyNote")}</p>

      <div className="panel">
        <span className="font-bold">{t("howMuch")}</span>
        <div className="grid grid-cols-3 gap-2">
          {AMOUNTS_CKB.map((value) => (
            <button key={value} aria-pressed={amount === value} onClick={() => setAmount(value)} disabled={opening}
              className="flex flex-col items-center gap-0.5 rounded-xl bg-page px-2 py-3 aria-pressed:bg-brand aria-pressed:text-white">
              <span className="text-lg font-extrabold">{naira(toNaira(value))}</span>
              <span className="text-xs opacity-80">{ckb(value)}</span>
            </button>
          ))}
        </div>
        <span className="text-[13px] text-muted">{t("paidWithCkb")}</span>
      </div>

      <div className="panel">
        <span className="font-bold">{t("yourWallet")}</span>
        {wallet ? (
          <span className="flex flex-col gap-0.5">
            <span className="truncate font-mono text-xs text-muted">{wallet.address}</span>
            <span className="text-sm">{t("walletBalance", { a: ckb(balance) })}</span>
          </span>
        ) : (
          <span className="text-[13px] text-muted">{t("connectWalletNote")}</span>
        )}
      </div>

      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px] text-muted">
        <li>✓ {t("closeAnyTime")}</li>
        <li>✓ {t("neverMore")}</li>
      </ul>

      <ErrorNote message={fiberError ?? error} />
      {wallet && !enough && !opening && <ErrorNote message={t("notEnoughCkb", { a: ckb(amount + FEE_MARGIN_CKB) })} />}
      {(step !== "idle" || opening) && (
        <p role="status" className="m-0 rounded-xl bg-weakening-soft px-3.5 py-3 text-sm text-[#4A2F05]">
          {step === "building" ? t("buildingFunding") : step === "signing" ? t("signInWalletTab") : t("waitingForChain")}
          {(step === "building" || step === "signing") && (
            <button className="ml-1 font-semibold text-brand underline" onClick={() => bridge!.openTab("sign")}>{t("openWalletTab")}</button>
          )}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-3">
        {channel?.unfunded && step === "idle" && (
          <button className="btn-ghost" onClick={cancel}>{t("cancelStuckChannel")}</button>
        )}
        {wallet && !enough && !opening && (
          <button className="btn-ghost" disabled={!bridge} onClick={() => bridge!.openTab()}>{t("openWalletTab")}</button>
        )}
        {wallet ? (
          <button className="btn" disabled={!fiber || !bridge || !enough || step !== "idle" || opening} onClick={open}>
            {fiber ? t("openChannel", { a: naira(toNaira(amount)) }) : t("startingWallet")}
          </button>
        ) : (
          <button className="btn" disabled={!bridge} onClick={() => bridge!.openTab("connect")}>{t("connectWallet")}</button>
        )}
      </div>
    </Screen>
  );
}
