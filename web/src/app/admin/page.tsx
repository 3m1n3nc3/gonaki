"use client";

import { useMemo, useState } from "react";
import { Kpi, PageHead, Table } from "@/components/admin/AdminShell";
import { SCAN_STATUS } from "@/components/admin/labels";
import { MapView } from "@/components/MapView";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { errorText } from "@/lib/util";
import { useApp } from "@/lib/app";
import { hectares, naira, seconds } from "@/lib/format";
import type { ScanStatus } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const TABLE_ROWS = 50;
const QUEUE_STATES: ScanStatus[] = ["awaiting_payment", "queued", "processing"];

export default function AdminOverview() {
  const { config } = useApp();
  const overview = useLoad(() => api.adminOverview(), []);
  const [query, setQuery] = useState("");
  const [rate, setRate] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const data = overview.data;
  const points = useMemo(() => (data?.field_points ?? []).map((p) => ({ lon: p.lon, lat: p.lat, colour: "#E3B53C" })), [data]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();

    return (data?.field_points ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.crop.includes(q)).slice(0, TABLE_ROWS);
  }, [data, query]);

  const act = async (action: () => Promise<string>) => {
    setError(null);
    try {
      setStatus(await action());
      await overview.reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const runNow = () => act(async () => `Queued ${(await api.runScheduled()).fields_due} automatic scans. Unconfirmed payments and outbreaks will be checked too.`);
  const saveRate = () => act(async () => `Saved. 1 CKB is now ₦${(await api.setRate(Number(rate))).naira_per_ckb}.`);

  const week = data?.week;
  const done = week?.scans.done ?? 0;
  const skipped = week?.scans.no_clear_image ?? 0;

  return (
    <>
      <PageHead title="Overview" note="The last 7 days in the northern Nigeria pilot">
        <button className="btn min-h-11 w-auto px-5 text-sm" onClick={runNow}>Scan all auto-scan fields now</button>
      </PageHead>
      <ErrorNote message={overview.error ?? error} />
      {status && <p role="status" className="m-0 text-sm text-healthy">{status}</p>}
      {!data && !overview.error && <Loading />}

      {data && week && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Farmers" value={data.farmers} note={`${data.fields} fields · ${hectares(data.hectares)}`} />
            <Kpi label="Scans this week" value={done} note={`${skipped} had no clear picture, not charged`} />
            <Kpi label="Paid over Fiber this week" value={naira(week.revenue_ngn)}
              note={`${week.payments} payments${week.avg_settle_ms != null ? ` · average ${seconds(week.avg_settle_ms)}` : ""}`} />
            <Kpi label="Paid out this week" value={naira(week.paid_out_ngn)} note={`${data.auto_scan_fields} fields scan automatically`} />
          </div>

          <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
            <div className="h-80 overflow-hidden rounded-[22px] bg-white">
              <MapView points={points} />
            </div>
            <div className="flex flex-col gap-3">
              <div className="panel">
                <span className="font-bold">Scan queue</span>
                {QUEUE_STATES.map((s) => (
                  <span key={s} className="flex justify-between text-sm">
                    <span className="text-muted">{SCAN_STATUS[s]}</span>
                    <b>{data.queue[s] ?? 0}</b>
                  </span>
                ))}
              </div>
              <div className="panel">
                <label className="label" htmlFor="rate">Naira for 1 CKB (now ₦{config?.naira_per_ckb ?? "…"})</label>
                <div className="flex gap-2">
                  <input id="rate" className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
                  <button className="btn min-h-12 w-auto px-4 text-sm" disabled={!(Number(rate) > 0)} onClick={saveRate}>Save</button>
                </div>
              </div>
            </div>
          </div>

          <PageHead title="Fields">
            <input className="input max-w-xs" placeholder="Field name or crop" aria-label="Search fields" value={query}
              onChange={(e) => setQuery(e.target.value)} />
          </PageHead>
          <Table head={["Field", "Name", "Crop", "Area", "Location"]}>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>#{p.id}</td>
                <td className="font-semibold">{p.name}</td>
                <td>{p.crop}</td>
                <td>{hectares(p.hectares)}</td>
                <td className="text-muted">{p.lat.toFixed(3)}, {p.lon.toFixed(3)}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  );
}
