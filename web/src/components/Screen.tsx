"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useLang } from "@/lib/i18n";
import { BackIcon } from "./icons";
import { TabBar } from "./TabBar";

/** One phone-width screen with an optional back link, title, and the main tab bar. */
export function Screen({ title, subtitle, back, tabs = false, actions, children }: {
  title?: ReactNode;
  subtitle?: ReactNode;
  back?: string;
  tabs?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLang();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <main className="flex flex-1 flex-col gap-4 px-5 pt-6 pb-6">
        {(title || back) && (
          <header className="flex items-center gap-3">
            {back && (
              <Link href={back} aria-label={t("back")}
                className="flex size-11 flex-none items-center justify-center rounded-full bg-white text-ink">
                <BackIcon />
              </Link>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              {title && <h1 className="m-0 truncate text-xl font-extrabold tracking-tight">{title}</h1>}
              {subtitle && <span className="truncate text-[13px] text-muted">{subtitle}</span>}
            </div>
            {actions}
          </header>
        )}
        {children}
      </main>
      {tabs && <TabBar />}
    </div>
  );
}

export function Loading() {
  const { t } = useLang();

  return <p className="py-10 text-center text-muted" role="status">{t("loading")}</p>;
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;

  return <p role="alert" className="rounded-xl bg-stressed-soft px-3.5 py-3 text-sm text-[#7a2214]">{message}</p>;
}
