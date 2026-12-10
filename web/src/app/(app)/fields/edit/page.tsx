"use client";

import { useRouter } from "next/navigation";
import { DeleteField } from "@/components/DeleteField";
import { FieldForm } from "@/components/FieldForm";
import { ErrorNote, Loading, Screen } from "@/components/Screen";
import { api } from "@/lib/api";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";
import { useLoad, useQueryInt } from "@/lib/useLoad";

export default function EditField() {
  useSignedIn();
  const router = useRouter();
  const { t } = useLang();
  const fieldId = useQueryInt("field");
  const field = useLoad(fieldId ? () => api.field(fieldId) : null, [fieldId]);
  const back = fieldId ? `/map/?field=${fieldId}` : "/fields/";

  if (!field.data?.is_owner) {
    return (
      <Screen back={back} title={t("editField")}>
        <ErrorNote message={field.error ?? (field.data ? t("ownerOnly") : null)} />
        {!field.data && !field.error && fieldId !== null && <Loading />}
      </Screen>
    );
  }

  return (
    <FieldForm key={field.data.id} field={field.data} back={back} saveLabel={t("saveChanges")} onSave={async (details, shape) => {
      await api.updateField(field.data!.id, { ...details, ...shape });
      router.push(back);
    }}>
      <DeleteField field={field.data} onDeleted={() => router.push("/fields/")} />
    </FieldForm>
  );
}
