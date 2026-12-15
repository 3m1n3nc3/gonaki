"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { overallColour } from "@/components/Health";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { CheckIcon, PauseIcon, PlayIcon, ShareIcon, UserPlusIcon, WarnIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Lang, LanguageReport } from "@/lib/types";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const SEVERITY = {
  ok: overallColour("healthy"),
  watch: overallColour("weakening"),
  urgent: overallColour("stressed"),
};

const LIKELIHOOD_BARS = { high: 3, medium: 2, low: 1 } as const;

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
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const when = scan.data?.acquired_at ? t("scanOf", { d: day(scan.data.acquired_at) }) : null;

  return (
    <Screen back={fieldId ? `/map/?field=${fieldId}&scan=${scanId}` : "/fields/"}
      title={field.data?.name ?? (field.error ? t("readReport") : "")} subtitle={when ?? undefined}
      actions={
        <div role="group" aria-label="Report language" className="flex flex-none gap-0.5 rounded-full bg-white p-1">
          <button className="seg min-h-9 px-3" aria-pressed={lang === "ha"} onClick={() => setLang("ha")}>Hausa</button>
          <button className="seg min-h-9 px-3" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
        </div>
      }>
      <ErrorNote message={scan.error} />
      {!scan.data && !scan.error && <Loading />}
      {report?.status === "failed" && <ErrorNote message={t("reportFailed")} />}
      {scan.data && (!report || report.status === "pending") && <p className="m-0 text-muted" role="status">{t("reportPending")}</p>}

      {content && (
        <div lang={lang} className="flex flex-col gap-4 pb-24">
          <button onClick={toggleSpeech} className="flex min-h-16 items-center gap-3 rounded-full bg-white py-2 pr-5 pl-2 text-left shadow-soft">
            <span className="flex size-12 flex-none items-center justify-center rounded-full bg-brand text-white">
              {speaking ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
            </span>
            <span className="text-[15px] font-bold">{speaking ? t("stop") : t("listenReport")}</span>
            <span aria-hidden="true" className={`ml-auto flex items-center gap-[3px] ${speaking ? "text-brand" : "text-[#B9C9BC]"}`}>
              {[10, 18, 26, 14, 22, 12, 18, 8].map((h, i) => (
                <span key={i} className={`w-[3px] rounded-full bg-current ${speaking ? "animate-pulse" : ""}`} style={{ height: h, animationDelay: `${i * 90}ms` }} />
              ))}
            </span>
          </button>

          <div className="flex flex-col gap-2.5 px-0.5 pt-1">
            <span className="pill" style={{ background: severity.bg, color: severity.fg }}>
              <span className="size-2 rounded-full" style={{ background: severity.fill }} aria-hidden="true" />
              {content.tag}
            </span>
            <h2 className="m-0 text-[26px] leading-[1.15] font-extrabold">{content.headline}</h2>
            <p className="m-0 text-base leading-relaxed text-[#2E3B33]">{content.body}</p>
          </div>

          {content.causes.length > 0 && (
            <div className="panel gap-1">
              <span className="eyebrow pb-1.5">{t("likelyCauses")}</span>
              {content.causes.map((cause, i) => (
                <div key={cause.name} className="flex gap-3 py-2">
                  <span className={`flex size-8 flex-none items-center justify-center rounded-[10px] text-sm font-extrabold ${
                    i === 0 ? "bg-weakening-soft text-[#6B4A06]" : "bg-brand-soft text-brand"}`}>{i + 1}</span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[15px] font-bold">{cause.name}</span>
                    <span className="text-[13px] leading-snug text-muted">{cause.why}</span>
                    <span className="flex items-center gap-1.5 pt-0.5 text-xs font-semibold text-muted">
                      <span className="flex gap-[3px]" aria-hidden="true">
                        {[1, 2, 3].map((n) => (
                          <span key={n} className={`h-[5px] w-3.5 rounded-full ${n <= LIKELIHOOD_BARS[cause.likelihood] ? "bg-amber" : "bg-page-deep"}`} />
                        ))}
                      </span>
                      {LIKELIHOOD[lang][cause.likelihood]}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {content.checks.length > 0 && (
            <div className="panel">
              <span className="eyebrow">{t("whatToCheck")}</span>
              <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                {content.checks.map((check) => (
                  <li key={check} className="flex gap-2.5 text-[15px] leading-snug">
                    <CheckIcon size={18} className="mt-px flex-none text-healthy" />
                    {check}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {content.area_note && (
            <Link href="/alerts/" className="flex items-start gap-3 rounded-[18px] bg-weakening-soft p-3.5 text-[#4A2F05] no-underline">
              <WarnIcon className="mt-0.5 flex-none text-[#8A4B06]" />
              <span className="text-sm leading-snug">{content.area_note}</span>
            </Link>
          )}

          <p className="m-0 text-[13px] text-muted">{content.safety}</p>

          <div className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-[480px] gap-2.5 bg-gradient-to-b from-page/0 via-page via-35% to-page px-5 pt-7 pb-[max(20px,env(safe-area-inset-bottom))]">
            <a className="btn flex-1" href={`https://wa.me/?text=${encodeURIComponent(content.share_text)}`} target="_blank" rel="noopener noreferrer">
              <ShareIcon size={18} />{t("sendWhatsApp")}
            </a>
            {fieldId && (
              <Link href={`/caretakers/?field=${fieldId}`} aria-label={t("caretakerBonus")} className="round size-14 text-brand shadow-soft">
                <UserPlusIcon size={20} />
              </Link>
            )}
          </div>
        </div>
      )}
    </Screen>
  );
}
