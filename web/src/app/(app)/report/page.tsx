"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { PauseIcon, PlayIcon, ShareIcon, WarnIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Lang, LanguageReport } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const SEVERITY = {
  ok: { bg: "#DDEFE2", fg: "#1A4D2C" },
  watch: { bg: "#FBEBD0", fg: "#6B4A06" },
  urgent: { bg: "#F6DCD6", fg: "#7A2214" },
};

const POLL_MS = 5000;
const MAX_POLLS = 36;

const LIKELIHOOD: Record<Lang, Record<string, string>> = {
  en: { high: "Likely", medium: "Possible", low: "Less likely" },
  ha: { high: "Mai yiwuwa sosai", medium: "Mai yiwuwa", low: "Ba sosai ba" },
};

function speakable(report: LanguageReport) {
  return [report.headline, report.body, ...report.checks, report.safety].join(". ");
}

export default function ReportPage() {
  useSignedIn();
  const { t, lang: appLang } = useLang();
  const scanId = useQueryInt("scan");
  const scan = useLoad(scanId ? () => api.scan(scanId) : null, [scanId]);
  const [lang, setLang] = useState<Lang>(appLang);
  const [speaking, setSpeaking] = useState(false);
  const [polls, setPolls] = useState(0);

  const report = scan.data?.report;
  const content = report?.content?.[lang];

  useEffect(() => setLang(appLang), [appLang]);

  useEffect(() => {
    const waiting = report ? report.status === "pending" : scan.data?.status === "done";
    if (!waiting || polls >= MAX_POLLS) return;

    const timer = setTimeout(() => {
      setPolls((n) => n + 1);
      scan.reload();
    }, POLL_MS);

    return () => clearTimeout(timer);
  }, [scan.data, report, scan.reload, polls]);

  useEffect(() => () => speechSynthesis?.cancel(), []);

  const toggleSpeech = () => {
    if (speaking || !content) {
      speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(speakable(content));
    const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang));
    utterance.lang = lang === "ha" ? "ha-NG" : "en-NG";
    if (voice) utterance.voice = voice;
    utterance.onend = () => setSpeaking(false);

    speechSynthesis.speak(utterance);
    setSpeaking(true);
  };

  const severity = SEVERITY[report?.severity ?? "ok"];
  const fieldId = scan.data?.field_id;

  return (
    <Screen back={fieldId ? `/map/?field=${fieldId}&scan=${scanId}` : "/fields/"} title={t("readReport")}
      subtitle={scan.data?.acquired_at ? day(scan.data.acquired_at) : undefined}
      actions={
        <div role="group" aria-label="Report language" className="flex gap-1 rounded-xl bg-white p-1">
          <button className="seg min-h-9 px-2.5" aria-pressed={lang === "ha"} onClick={() => setLang("ha")}>Hausa</button>
          <button className="seg min-h-9 px-2.5" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
        </div>
      }>
      <ErrorNote message={scan.error} />
      {!scan.data && !scan.error && <Loading />}
      {report?.status === "failed" && <ErrorNote message={t("reportFailed")} />}
      {scan.data && (!report || report.status === "pending") && <p className="m-0 text-muted" role="status">{t("reportPending")}</p>}

      {content && (
        <div lang={lang} className="flex flex-col gap-4">
          <button onClick={toggleSpeech} className="flex items-center gap-3 rounded-2xl bg-brand p-3 text-left text-white">
            <span className="flex size-11 items-center justify-center rounded-full bg-white/15">{speaking ? <PauseIcon /> : <PlayIcon />}</span>
            <span className="font-semibold">{speaking ? t("stop") : t("listen")}</span>
          </button>

          <div className="flex flex-col gap-2">
            <span className="pill" style={{ background: severity.bg, color: severity.fg }}>{content.tag}</span>
            <h2 className="m-0 text-2xl leading-tight font-extrabold">{content.headline}</h2>
            <p className="m-0 text-[16px] leading-relaxed">{content.body}</p>
          </div>

          {content.causes.length > 0 && (
            <div className="panel">
              <span className="label">{t("likelyCauses")}</span>
              {content.causes.map((cause) => (
                <div key={cause.name} className="flex flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-bold">{cause.name}</span>
                    <span className="flex-none text-xs font-semibold text-muted">{LIKELIHOOD[lang][cause.likelihood]}</span>
                  </div>
                  <span className="text-sm text-muted">{cause.why}</span>
                </div>
              ))}
            </div>
          )}

          {content.checks.length > 0 && (
            <div className="panel">
              <span className="label">{t("whatToCheck")}</span>
              <ol className="m-0 flex flex-col gap-1.5 pl-5">
                {content.checks.map((check) => <li key={check}>{check}</li>)}
              </ol>
            </div>
          )}

          {content.area_note && (
            <Link href="/alerts/" className="flex items-start gap-3 rounded-2xl bg-weakening-soft p-3.5 text-[#4A2F05] no-underline">
              <WarnIcon className="mt-0.5 flex-none text-[#8A4B06]" />
              <span className="text-sm leading-snug">{content.area_note}</span>
            </Link>
          )}

          <p className="m-0 text-[13px] text-muted">{content.safety}</p>

          <div className="flex flex-col gap-3">
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(content.share_text)}`} target="_blank" rel="noopener noreferrer">
              <ShareIcon size={20} />{t("shareWhatsApp")}
            </a>
            {fieldId && <Link className="btn-ghost" href={`/caretakers/?field=${fieldId}`}>{t("caretakerBonus")}</Link>}
          </div>
        </div>
      )}
    </Screen>
  );
}
