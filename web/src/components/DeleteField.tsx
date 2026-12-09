"use client";

import { useState } from "react";
import { ErrorNote } from "@/components/Screen";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import type { Field } from "@/lib/types";
import { errorText } from "@/lib/util";

/** A delete button that asks the owner to confirm before the field and its scans are removed. */
export function DeleteField({ field, onDeleted }: { field: Field; onDeleted: () => void }) {
  const { t } = useLang();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);

    try {
      await api.deleteField(field.id);
      onDeleted();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  if (!asking) {
    return <button type="button" className="btn-ghost text-stressed" onClick={() => setAsking(true)}>{t("deleteField")}</button>;
  }

  return (
    <div role="alertdialog" aria-labelledby="delete-question" className="flex flex-col gap-3 rounded-2xl bg-stressed-soft p-4">
      <p id="delete-question" className="m-0 text-sm text-[#7a2214]">{t("deleteFieldConfirm", { f: field.name })}</p>
      <ErrorNote message={error} />
      <button type="button" className="btn bg-stressed hover:bg-[#8c2919]" disabled={busy} onClick={remove}>{t("deleteFieldYes")}</button>
      <button type="button" className="btn-ghost" disabled={busy} onClick={() => setAsking(false)}>{t("deleteFieldKeep")}</button>
    </div>
  );
}
