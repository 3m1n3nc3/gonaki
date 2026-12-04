"use client";

import { useState } from "react";
import { PageHead, Table } from "@/components/admin/AdminShell";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { day, dayTime, naira } from "@/lib/format";
import { usePaged } from "@/lib/useLoad";

const FILTERS = [
  ["", "All"],
  ["queued", "Queued"],
  ["processing", "Processing"],
  ["done", "Done"],
  ["no_clear_image", "Skipped, not charged"],
  ["failed", "Failed"],
] as const;

export default function AdminScans() {
  const [status, setStatus] = useState("");
  const scans = usePaged((beforeId) => api.adminScans(status || undefined, beforeId), [status]);

  return (
    <>
      <PageHead title="Scans" note="A scan is charged only once a clear image is found." />
      <div role="group" aria-label="Filter scans" className="flex flex-wrap gap-2">
        {FILTERS.map(([value, label]) => (
          <button key={value} aria-pressed={status === value} onClick={() => setStatus(value)}
            className="min-h-10 rounded-full bg-white px-4 text-sm font-semibold text-muted aria-pressed:bg-brand aria-pressed:text-white">
            {label}
          </button>
        ))}
      </div>
      <ErrorNote message={scans.error} />
      {!scans.data && !scans.error && <Loading />}

      {scans.data && (
        <Table head={["Scan", "Field", "Started by", "Image", "Status", "Charged", "Report"]}>
          {scans.data.items.map((s) => (
            <tr key={s.id}>
              <td>#{s.id}<div className="text-xs text-muted">{dayTime(s.created_at)}</div></td>
              <td>#{s.field_id}</td>
              <td>{s.trigger}</td>
              <td>{s.acquired_at ? `${day(s.acquired_at)} · ${Math.round((s.cloud_fraction ?? 0) * 100)}% cloud` : "–"}</td>
              <td>{s.status.replaceAll("_", " ")}</td>
              <td>{s.payment?.status === "paid" || s.trigger === "auto" ? naira(s.price_ngn) : "–"}</td>
              <td className="max-w-xs">
                {s.report?.content
                  ? <><b>{s.report.severity}</b> · {s.report.content.en.headline}</>
                  : s.report?.status ?? "–"}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {scans.data?.next_before_id && <button className="btn-ghost max-w-xs" onClick={scans.more}>Show more</button>}
    </>
  );
}
