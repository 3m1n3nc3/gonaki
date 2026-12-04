"use client";

import { useLang } from "@/lib/i18n";
import type { Field, Overall, Patch } from "@/lib/types";

const COLOURS: Record<Overall, { fill: string; bg: string; fg: string }> = {
  healthy: { fill: "#3E9A57", bg: "#DDEFE2", fg: "#1A4D2C" },
  weakening: { fill: "#E3B53C", bg: "#FBEBD0", fg: "#6B4A06" },
  stressed: { fill: "#A8321F", bg: "#F6DCD6", fg: "#7A2214" },
  no_data: { fill: "#9AA59D", bg: "#E6EAE5", fg: "#3E4A42" },
  out_of_season: { fill: "#B8A97E", bg: "#EFE9D8", fg: "#5A4E2C" },
};

const DIRECTIONS_HA: Record<string, string> = {
  north: "arewa", south: "kudu", east: "gabas", west: "yamma", "north-east": "arewa maso gabas",
  "north-west": "arewa maso yamma", "south-east": "kudu maso gabas", "south-west": "kudu maso yamma",
  centre: "tsakiya", spread: "ko'ina",
};

export const overallColour = (overall: Overall | null | undefined) => COLOURS[overall ?? "no_data"];

/** A short label for a scan's overall health, naming where a problem sits when there is one. */
export function useHealthLabel() {
  const { t, lang } = useLang();

  return (overall: Overall | null | undefined, patch?: Patch | null) => {
    const where = patch && patch.direction !== "spread" ? (lang === "ha" ? DIRECTIONS_HA[patch.direction] : patch.direction) : null;
    switch (overall) {
      case "healthy": return t("healthy");
      case "out_of_season": return t("outOfSeason");
      case "stressed": return where ? `${t("stressed")} · ${where}` : t("stressed");
      case "weakening": return where ? `${t("weakening")} · ${where}` : t("weakening");
      default: return t("noData");
    }
  };
}

export function HealthPill({ overall, patch }: { overall: Overall | null | undefined; patch?: Patch | null }) {
  const label = useHealthLabel();
  const colour = overallColour(overall);

  return (
    <span className="pill" style={{ background: colour.bg, color: colour.fg }}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" rx="2" fill={colour.fill} /></svg>
      {label(overall, patch)}
    </span>
  );
}

/** The field's outline drawn to scale, coloured by its latest health. */
export function FieldThumb({ field, size = 96 }: { field: Pick<Field, "boundary" | "latest_scan">; size?: number }) {
  const ring = field.boundary.coordinates[0];
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const pad = size * 0.12;
  const scale = (size - pad * 2) / span;
  const points = ring.map(([x, y]) => `${pad + (x - minX) * scale},${size - pad - (y - minY) * scale}`).join(" ");

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="flex-none rounded-xl bg-[#CDBF9A]">
      <polygon points={points} fill={overallColour(field.latest_scan?.overall).fill} stroke="#fff" strokeWidth={2} />
    </svg>
  );
}
