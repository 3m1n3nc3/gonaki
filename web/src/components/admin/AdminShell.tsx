"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LeafIcon } from "@/components/icons";
import { useApp } from "@/lib/app";
import { useSignedIn } from "@/lib/guard";

const NAV = [
  ["/admin/", "Overview and farms"],
  ["/admin/scans/", "Scans"],
  ["/admin/payments/", "Payments"],
  ["/admin/outbreaks/", "Outbreak map"],
  ["/admin/pests/", "Pest calendar"],
] as const;

/** The admin's sidebar and page frame, shown only to admins. */
export function AdminShell({ children }: { children: ReactNode }) {
  useSignedIn();
  const path = usePathname();
  const { user } = useApp();

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="flex flex-none flex-col gap-4 bg-brand-dark p-4 text-white md:sticky md:top-0 md:h-dvh md:w-60">
        <span className="flex items-center gap-2.5 px-2 text-lg font-extrabold tracking-tight">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand"><LeafIcon size={20} /></span>
          Gonaki admin
        </span>
        <nav aria-label="Admin" className="flex gap-1 overflow-x-auto md:flex-1 md:flex-col">
          {NAV.map(([href, label]) => {
            const on = path === href || path + "/" === href;

            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={`flex min-h-11 flex-none items-center rounded-full px-4 text-sm font-semibold no-underline transition ${
                  on ? "bg-amber font-bold text-brand-dark" : "text-[#D5E6DA] hover:bg-white/10 hover:text-white"}`}>
                {label}
              </Link>
            );
          })}
          <Link href="/fields/"
            className="flex min-h-11 flex-none items-center rounded-full px-4 text-sm font-semibold text-[#D5E6DA] no-underline transition hover:bg-white/10 hover:text-white md:mt-auto">
            Farmer view
          </Link>
        </nav>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-5 p-5 md:p-8">
        {user && !user.is_admin ? <p className="text-muted">This page is for Gonaki admins.</p> : children}
      </main>
    </div>
  );
}

export function PageHead({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[28px] font-extrabold">{title}</h1>
        {note && <span className="text-sm text-muted">{note}</span>}
      </div>
      {children}
    </div>
  );
}

export function Kpi({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-[22px] bg-white p-5 shadow-soft">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      <span className="text-[28px] font-extrabold tracking-tight">{value}</span>
      {note && <span className="text-[13px] text-muted">{note}</span>}
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-[22px] bg-white">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="border-b border-line bg-[#F8FAF7] px-3.5 py-2.5 text-left text-xs font-bold tracking-wider text-muted uppercase">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:border-b [&_td]:border-[#EEF1EE] [&_td]:px-3.5 [&_td]:py-3">{children}</tbody>
      </table>
    </div>
  );
}
