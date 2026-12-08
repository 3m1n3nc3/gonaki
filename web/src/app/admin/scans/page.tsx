"use client";

import { useState } from "react";
import { PageHead, Table } from "@/components/admin/AdminShell";
import { REPORT_STATUS, SCAN_STATUS, SCAN_TRIGGER, SEVERITY } from "@/components/admin/labels";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { day, dayTime, naira } from "@/lib/format";
import { usePaged } from "@/lib/useLoad";

const FILTERS = [
  ["", "All"],
  ["queued", SCAN_STATUS.queued],
  ["processing", SCAN_STATUS.processing],
  ["done", SCAN_STATUS.done],
  ["no_clear_image", SCAN_STATUS.no_clear_image],
  ["failed", SCAN_STATUS.failed],
] as const;

export default function AdminScans() {
  const [status, setStatus] = useState("");
  const scans = usePaged((beforeId) => api.adminScans(status || undefined, beforeId), [status]);

  return (
    <>
      <PageHead title="Scans" note="Farmers only pay for a scan when the satellite has a clear picture of the field." />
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
              <td>{SCAN_TRIGGER[s.trigger]}</td>
              <td>{s.acquired_at ? `${day(s.acquired_at)} · ${Math.round((s.cloud_fraction ?? 0) * 100)}% cloud` : "–"}</td>
              <td>{SCAN_STATUS[s.status]}</td>
              <td>{s.payment?.status === "paid" || s.trigger === "auto" ? naira(s.price_ngn) : "–"}</td>
              <td className="max-w-xs">
                {s.report?.content
                  ? <><b>{s.report.severity ? SEVERITY[s.report.severity] : "–"}</b> · {s.report.content.en.headline}</>
                  : s.report ? REPORT_STATUS[s.report.status] : "–"}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {scans.data?.next_before_id && <button className="btn-ghost max-w-xs" onClick={scans.more}>Show more</button>}
    </>
  );
}
