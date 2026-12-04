"use client";

import { useMemo } from "react";
import { PageHead } from "@/components/admin/AdminShell";
import { MapView } from "@/components/MapView";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { usePaged } from "@/lib/useLoad";

export default function AdminOutbreaks() {
  const alerts = usePaged((beforeId) => api.adminOutbreaks(beforeId), []);
  const points = useMemo(
    () => (alerts.data?.items ?? []).map((a) => ({ lon: a.lon, lat: a.lat, colour: "#A8321F", size: 8 + Math.min(a.fields_weakened, 20) })),
    [alerts.data],
  );

  return (
    <>
      <PageHead title="Outbreak map" note="Clusters where many fields of the same crop weakened in the same week. Farmers nearby are alerted." />
      <ErrorNote message={alerts.error} />
      <div className="h-96 overflow-hidden rounded-[14px] bg-white">
        <MapView points={points} />
      </div>
      {!alerts.data && !alerts.error && <Loading />}
      {alerts.data?.items.length === 0 && <p className="m-0 text-sm text-muted">No outbreaks found yet.</p>}

      <div className="grid gap-3 lg:grid-cols-2">
        {alerts.data?.items.map((a) => (
          <article key={a.id} className="panel">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-lg font-extrabold">{a.likely_pest?.name ?? a.crop}</span>
              <span className="text-[13px] text-muted">{day(a.created_at)}</span>
            </span>
            <span className="text-sm text-muted">
              {a.fields_weakened} of {a.fields_total} {a.crop} fields within {Math.round(a.radius_km)} km · {a.lat.toFixed(3)}, {a.lon.toFixed(3)}
            </span>
            {a.summary && <p className="m-0 text-[15px]">{a.summary}</p>}
          </article>
        ))}
      </div>
      {alerts.data?.next_before_id && <button className="btn-ghost max-w-xs" onClick={alerts.more}>Show more</button>}
    </>
  );
}
