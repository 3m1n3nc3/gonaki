"use client";

import { useState } from "react";
import { PageHead, Table } from "@/components/admin/AdminShell";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { errorText } from "@/lib/util";
import { useApp } from "@/lib/app";
import type { PestEntry } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KINDS: PestEntry["kind"][] = ["pest", "disease", "weed"];

function blank(crop: string): PestEntry {
  return { crop, name: "", name_ha: "", kind: "pest", months: [], region: "Northern Nigeria", signs: "", checks: "", active: true };
}

function PestForm({ entry, crops, onSaved, onCancel }: {
  entry: PestEntry;
  crops: { key: string; name: string }[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [error, setError] = useState<string | null>(null);
  const set = (change: Partial<PestEntry>) => setDraft((d) => ({ ...d, ...change }));

  const toggleMonth = (month: number) =>
    set({ months: draft.months.includes(month) ? draft.months.filter((m) => m !== month) : [...draft.months, month].sort((a, b) => a - b) });

  const save = async () => {
    setError(null);
    try {
      await api.savePest(draft);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="panel">
      <span className="font-bold">{draft.id ? `Edit ${entry.name}` : "New entry"}</span>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1"><span className="label">Name</span>
          <input className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="flex flex-col gap-1"><span className="label">Hausa name</span>
          <input className="input" value={draft.name_ha} onChange={(e) => set({ name_ha: e.target.value })} /></label>
        <label className="flex flex-col gap-1"><span className="label">Crop</span>
          <select className="input" value={draft.crop} onChange={(e) => set({ crop: e.target.value })}>
            {crops.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select></label>
        <label className="flex flex-col gap-1"><span className="label">Kind</span>
          <select className="input" value={draft.kind} onChange={(e) => set({ kind: e.target.value as PestEntry["kind"] })}>
            {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select></label>
        <label className="flex flex-col gap-1 sm:col-span-2"><span className="label">Region</span>
          <input className="input" value={draft.region} onChange={(e) => set({ region: e.target.value })} /></label>
      </div>
      <div role="group" aria-label="Months" className="flex flex-wrap gap-1.5">
        {MONTHS.map((m, i) => (
          <button key={m} aria-pressed={draft.months.includes(i + 1)} onClick={() => toggleMonth(i + 1)}
            className="min-h-10 min-w-12 rounded-lg bg-page px-2 text-sm font-semibold text-muted aria-pressed:bg-brand aria-pressed:text-white">{m}</button>
        ))}
      </div>
      <label className="flex flex-col gap-1"><span className="label">Signs in the field</span>
        <textarea className="input py-2" rows={2} value={draft.signs} onChange={(e) => set({ signs: e.target.value })} /></label>
      <label className="flex flex-col gap-1"><span className="label">What to check</span>
        <textarea className="input py-2" rows={2} value={draft.checks} onChange={(e) => set({ checks: e.target.value })} /></label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} /> Used in reports and alerts
      </label>
      <ErrorNote message={error} />
      <div className="flex gap-2">
        <button className="btn min-h-11 w-auto px-5 text-sm" onClick={save}>Save</button>
        <button className="btn-ghost min-h-11 w-auto bg-page px-5 text-sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export default function PestCalendar() {
  const { config } = useApp();
  const [crop, setCrop] = useState("");
  const [editing, setEditing] = useState<PestEntry | null>(null);
  const pests = useLoad(() => api.pests(crop || undefined), [crop]);
  const crops = config?.crops ?? [];

  return (
    <>
      <PageHead title="Regional pest calendar" note="Which pests and diseases to expect, where and in which months. Every report and outbreak alert draws on this list.">
        <button className="btn min-h-11 w-auto px-5 text-sm" disabled={!crops.length}
          onClick={() => setEditing(blank(crop || crops[0].key))}>Add entry</button>
      </PageHead>
      <div role="group" aria-label="Filter by crop" className="flex flex-wrap gap-2">
        {[{ key: "", name: "All crops" }, ...crops].map((c) => (
          <button key={c.key} aria-pressed={crop === c.key} onClick={() => setCrop(c.key)}
            className="min-h-10 rounded-full bg-white px-4 text-sm font-semibold text-muted aria-pressed:bg-brand aria-pressed:text-white">{c.name}</button>
        ))}
      </div>

      {editing && (
        <PestForm key={editing.id ?? "new"} entry={editing} crops={crops} onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            pests.reload();
          }} />
      )}

      <ErrorNote message={pests.error} />
      {!pests.data && !pests.error && <Loading />}
      {pests.data && (
        <Table head={["Name", "Crop", "Kind", "Months", "Region", ""]}>
          {pests.data.map((p) => (
            <tr key={p.id} className={p.active ? "" : "opacity-50"}>
              <td><b>{p.name}</b><div className="text-xs text-muted">{p.name_ha}</div></td>
              <td>{crops.find((c) => c.key === p.crop)?.name ?? p.crop}</td>
              <td>{p.kind}</td>
              <td>{p.months.map((m) => MONTHS[m - 1]).join(", ")}</td>
              <td>{p.region}</td>
              <td><button className="min-h-10 px-2 font-semibold text-brand" onClick={() => setEditing(p)}>Edit</button></td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
