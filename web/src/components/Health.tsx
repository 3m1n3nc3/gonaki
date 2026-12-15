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

export function HealthPill({ overall, patch, className = "" }: { overall: Overall | null | undefined; patch?: Patch | null; className?: string }) {
  const label = useHealthLabel();
  const colour = overallColour(overall);

  return (
    <span className={`pill ${className}`} style={{ background: colour.bg, color: colour.fg }}>
      <span className="size-2 rounded-full" style={{ background: colour.fill }} aria-hidden="true" />
      {label(overall, patch)}
    </span>
  );
}

const SATELLITE_EXPORT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";

/** A satellite picture around the field with its outline drawn on top, tinted by its latest health. */
export function FieldHero({ field, width = 700, height = 356 }: { field: Pick<Field, "boundary" | "latest_scan">; width?: number; height?: number }) {
  const ring = field.boundary.coordinates[0];
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const aspect = width / height;
  const spanY = Math.max(maxY - minY, (maxX - minX) / aspect) * 1.6 || 0.001;
  const spanX = spanY * aspect;
  const [cx, cy] = [(minX + maxX) / 2, (minY + maxY) / 2];
  const [left, bottom] = [cx - spanX / 2, cy - spanY / 2];
  const bbox = [left, bottom, left + spanX, bottom + spanY].map((n) => n.toFixed(6)).join(",");
  const src = `${SATELLITE_EXPORT}?bbox=${bbox}&bboxSR=4326&imageSR=4326&size=${width},${height}&format=jpg&f=image`;
  const points = ring.map(([x, y]) => `${((x - left) / spanX) * width},${height - ((y - bottom) / spanY) * height}`).join(" ");

  return (
    <div className="relative h-full w-full bg-[#5F6B4E]">
      <img src={src} alt="" crossOrigin="anonymous" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 h-full w-full">
        <polygon points={points} fill={overallColour(field.latest_scan?.overall).fill} fillOpacity={0.42} stroke="#fff" strokeWidth={5} strokeLinejoin="round" />
      </svg>
      <span className="absolute right-2 bottom-1.5 text-[9px] font-medium text-white/80">© Esri, Maxar</span>
    </div>
  );
}

/** One bar split by how many hectares are healthy, getting weaker and struggling. */
export function HealthSplit({ healthy, weakening, stressed }: { healthy: number; weakening: number; stressed: number }) {
  const total = healthy + weakening + stressed || 1;
  const parts = [[healthy, COLOURS.healthy.fill], [weakening, COLOURS.weakening.fill], [stressed, COLOURS.stressed.fill]] as const;

  return (
    <div className="flex h-2 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
      {parts.filter(([ha]) => ha > 0).map(([ha, fill]) => (
        <span key={fill} className="rounded-full" style={{ width: `${(ha / total) * 100}%`, background: fill }} />
      ))}
    </div>
  );
}
