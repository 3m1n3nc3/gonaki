"use client";

import { useRouter } from "next/navigation";
import { FieldForm } from "@/components/FieldForm";
import { api } from "@/lib/api";
import { useSignedIn } from "@/lib/guard";
import { useLang } from "@/lib/i18n";

export default function DrawField() {
  useSignedIn();
  const router = useRouter();
  const { t } = useLang();

  return (
    <FieldForm back="/fields/" saveLabel={t("saveField")} onSave={async (details, shape) => {
      const field = await api.createField({ ...details, ...shape });
      router.push(`/scan/?field=${field.id}`);
    }} />
  );
}
