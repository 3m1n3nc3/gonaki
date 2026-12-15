"use client";

import { useState, type FormEvent } from "react";
import { ErrorNote } from "@/components/Screen";
import { LeafIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { errorText } from "@/lib/util";
import { useApp } from "@/lib/app";
import { useLang } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

export default function Welcome() {
  const { setUser } = useApp();
  const { t, lang, setLang } = useLang();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      if (!sent) {
        const result = await api.sendCode(phone);
        setDemoCode(result.demo_code);
        setSent(true);
      } else {
        const session = await api.verify(phone, code, lang);
        api.token = session.token;
        setUser(session.user);
        const next = new URLSearchParams(location.search).get("next");
        location.replace(next?.startsWith("/") ? next : session.user.is_admin ? "/admin/" : "/fields/");
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const choice = (value: Lang, title: string, note: string) => (
    <button type="button" aria-pressed={lang === value} onClick={() => setLang(value)}
      className={`flex flex-1 flex-col items-start gap-0.5 rounded-[22px] p-4 text-left transition ${lang === value ? "bg-brand text-white shadow-brand" : "bg-white text-ink"}`}>
      <span className="text-lg font-bold">{title}</span>
      <span className={`text-[13px] ${lang === value ? "text-[#D5E6DA]" : "text-muted"}`}>{note}</span>
    </button>
  );

  return (
    <form onSubmit={submit} className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-6 px-6 pt-12 pb-8">
      <div className="flex flex-col gap-3">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-brand text-white"><LeafIcon size={30} /></span>
        <h1 className="m-0 text-[40px] leading-none font-extrabold">Gonaki</h1>
        <p className="m-0 text-[17px] leading-snug">{t("tagline")}</p>
      </div>

      <div role="group" aria-labelledby="language-label" className="flex flex-col gap-2.5">
        <span id="language-label" className="label">Choose your language · Zaɓi harshe</span>
        <div className="flex gap-3">
          {choice("ha", "Hausa", "Harshen Hausa")}
          {choice("en", "English", "Reports in English")}
        </div>
        <span className="text-[13px] text-muted">{t("bothLanguages")}</span>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="phone" className="label">{t("phone")}</label>
        <div className="flex items-center gap-2">
          <span className="flex min-h-12 items-center rounded-2xl bg-white px-3.5 font-semibold">+234</span>
          <input id="phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="803 000 0000" required
            value={phone} disabled={sent} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <span className="text-[13px] text-muted">{t("codeSent")}</span>
      </div>

      {sent && (
        <div className="flex flex-col gap-2">
          <label htmlFor="code" className="label">{t("code")}</label>
          <input id="code" className="input tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
            value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          {demoCode && <span className="text-[13px] text-muted">{t("demoCode")} <strong className="text-ink">{demoCode}</strong></span>}
        </div>
      )}

      <ErrorNote message={error} />

      <div className="mt-auto flex flex-col gap-3">
        <button className="btn" disabled={busy}>{sent ? t("signIn") : t("continue")}</button>
        <p className="m-0 text-center text-sm text-muted">{t("caretakerInvite")}</p>
      </div>
    </form>
  );
}
