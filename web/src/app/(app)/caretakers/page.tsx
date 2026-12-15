"use client";

import { useEffect, useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { ShareIcon } from "@/components/icons";
import { api } from "@/lib/api";
import { naira } from "@/lib/format";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { useAction } from "@/lib/useAction";
import { useLoad, useQueryInt } from "@/lib/useLoad";

const BONUS_STEP = 100;

export default function Caretakers() {
  useSignedIn();
  const { t } = useLang();
  const fieldId = useQueryInt("field");
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const people = useLoad(fieldId ? () => api.caretakers(fieldId) : null, [fieldId]);
  const [bonus, setBonus] = useState(0);
  const { busy, error, note, setNote, run } = useAction();

  useEffect(() => {
    if (field.data) setBonus(field.data.caretaker_bonus_ngn);
  }, [field.data]);

  const saveBonus = () => run(async () => {
    field.setData(await api.updateField(fieldId!, { caretaker_bonus_ngn: bonus }));
    setNote(t("saved"));
  });

  const invite = () => run(async () => {
    const { token } = await api.invite(fieldId!);
    const link = `${location.origin}/join/?token=${encodeURIComponent(token)}`;
    const text = t("inviteText", { f: field.data!.name, l: link });
    location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  });

  const remove = (userId: number) => run(async () => {
    await api.removeCaretaker(fieldId!, userId);
    await people.reload();
  });

  return (
    <Screen back={fieldId ? `/map/?field=${fieldId}` : "/fields/"} title={t("caretakers")} subtitle={field.data?.name}>
      <ErrorNote message={field.error ?? people.error} />
      {!field.data && !field.error && <Loading />}

      {field.data && (
        <>
          <div className="panel">
            <span className="flex flex-col">
              <span className="font-bold">{t("bonusPerPatch")}</span>
              <span className="text-[13px] text-muted">{t("bonusNote")}</span>
            </span>
            <div className="flex items-center justify-between">
              <button className="flex size-12 items-center justify-center rounded-full bg-page text-2xl font-bold" aria-label={t("less")}
                onClick={() => setBonus((b) => Math.max(0, b - BONUS_STEP))}>−</button>
              <span className="text-2xl font-extrabold">{naira(bonus)}</span>
              <button className="flex size-12 items-center justify-center rounded-full bg-page text-2xl font-bold" aria-label={t("more")}
                onClick={() => setBonus((b) => b + BONUS_STEP)}>+</button>
            </div>
            <button className="btn-ghost bg-page" disabled={busy || bonus === field.data.caretaker_bonus_ngn} onClick={saveBonus}>
              {t("save")}
            </button>
          </div>

          <h2 className="m-0 mt-1 text-[15px] font-bold">{t("caretakers")}</h2>
          {people.data?.length === 0 && <p className="m-0 text-sm text-muted">{t("noCaretakers")}</p>}
          {people.data?.map((person) => (
            <div key={person.id} className="flex items-center gap-3 rounded-[22px] bg-white p-3.5">
              <span className="flex size-11 flex-none items-center justify-center rounded-full bg-healthy-soft font-bold text-brand">
                {(person.name ?? person.phone).slice(0, 1).toUpperCase()}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-bold">{person.name ?? person.phone}</span>
                <span className={`text-[13px] ${person.has_wallet ? "text-healthy" : "text-muted"}`}>
                  {person.has_wallet ? t("walletConnected") : t("noWallet")}
                </span>
              </span>
              <button className="min-h-11 rounded-xl px-3 text-sm font-semibold text-stressed" disabled={busy}
                onClick={() => remove(person.id)}>{t("remove")}</button>
            </div>
          ))}

          <ErrorNote message={error} />
          {note && <p role="status" className="m-0 rounded-xl bg-healthy-soft px-3.5 py-3 text-sm text-[#1A4D2C]">{note}</p>}

          <div className="mt-auto">
            <button className="btn" disabled={busy} onClick={invite}>
              <ShareIcon size={20} />
              {t("inviteWhatsApp")}
            </button>
          </div>
        </>
      )}
    </Screen>
  );
}
