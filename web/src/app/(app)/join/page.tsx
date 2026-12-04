"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { api } from "@/lib/api";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import type { Field } from "@/lib/types";
import { errorText } from "@/lib/util";

export default function Join() {
  useSignedIn();
  const { t } = useLang();
  const [field, setField] = useState<Field | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(location.search).get("token");
    if (!api.token) return;
    if (!token) {
      setMissing(true);
      return;
    }

    api.acceptInvite(token).then(setField, (e) => setError(errorText(e)));
  }, []);

  return (
    <Screen title={t("joinTeam")}>
      <ErrorNote message={missing ? t("inviteMissing") : error} />
      {!field && !error && !missing && <Loading />}
      {field && (
        <>
          <p className="m-0 text-lg font-bold">{t("joined", { f: field.name })}</p>
          <p className="m-0 text-[15px] text-muted">{t("caretakerWalletNote")}</p>
          <div className="mt-auto flex flex-col gap-3">
            <Link href="/topup/" className="btn-ghost">{t("addMoney")}</Link>
            <Link href={`/map/?field=${field.id}`} className="btn">{t("goToFields")}</Link>
          </div>
        </>
      )}
    </Screen>
  );
}
