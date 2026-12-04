export type Lang = "ha" | "en";

export interface User {
  id: number;
  phone: string;
  name: string | null;
  lang: Lang;
  is_admin: boolean;
  fiber_pubkey: string | null;
}

export interface Patch {
  hectares: number;
  direction: string;
  share: number;
}

export interface HealthSummary {
  mean_ndvi: number | null;
  expected_ndvi: number;
  healthy_ha: number;
  weakening_ha: number;
  stressed_ha: number;
  no_data_ha: number;
  field_ha: number;
  overall: Overall;
  stressed_patch: Patch | null;
  weakened_ha: number;
  improved_ha: number;
  weakened_patch: Patch | null;
  change_mean: number | null;
  zones: Record<string, number>;
}

export type Overall = "healthy" | "weakening" | "stressed" | "no_data" | "out_of_season";

export interface Growth {
  stage: string;
  label_en: string;
  label_ha: string;
  week: number;
  total_weeks: number;
  expected_decline?: boolean;
}

export interface Field {
  id: number;
  name: string;
  crop: string;
  season: "rainy" | "dry";
  planted_on: string | null;
  hectares: number;
  boundary: GeoJSON.Polygon;
  auto_scan: boolean;
  auto_scan_days: number;
  alert_on_change_only: boolean;
  next_auto_scan_on: string | null;
  caretaker_bonus_ngn: number;
  is_owner: boolean;
  growth: Growth;
  latest_scan: { id: number; acquired_at: string | null; overall: Overall | null; stressed_patch: Patch | null } | null;
}

export interface Quote {
  available: boolean;
  price_ngn: number;
  price_ckb: number;
  scene_date: string | null;
  cloud_percent: number | null;
  skipped_scenes: number;
}

export type PaymentStatus = "queued" | "sending" | "pending" | "paid" | "failed" | "expired" | "cancelled" | "unknown";

export interface Payment {
  id: number;
  purpose: "scan" | "budget" | "bonus" | "refund";
  direction: "in" | "out";
  amount_ngn: number;
  amount_ckb: number;
  status: PaymentStatus;
  request: string | null;
  field_id: number | null;
  settle_ms: number | null;
  created_at: string;
  settled_at: string | null;
  expires_at: string | null;
}

export interface Cause {
  name: string;
  likelihood: "high" | "medium" | "low";
  why: string;
}

export interface LanguageReport {
  tag: string;
  headline: string;
  body: string;
  causes: Cause[];
  checks: string[];
  area_note: string | null;
  safety: string;
  share_text: string;
}

export interface Report {
  status: "pending" | "done" | "failed";
  severity: "ok" | "watch" | "urgent" | null;
  content: { severity: string; en: LanguageReport; ha: LanguageReport } | null;
}

export type ScanStatus = "awaiting_payment" | "queued" | "processing" | "done" | "failed" | "no_clear_image" | "cancelled";

export interface Scan {
  id: number;
  field_id: number;
  trigger: "manual" | "auto" | "admin";
  status: ScanStatus;
  scene_id: string | null;
  acquired_at: string | null;
  cloud_fraction: number | null;
  price_ngn: number;
  growth: Growth | null;
  summary: HealthSummary | null;
  image_corners: [number, number][] | null;
  health_url: string | null;
  change_url: string | null;
  payment: Payment | null;
  report: Report | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  next_before_id: number | null;
}

export interface HistoryPoint {
  date: string;
  mean_ndvi: number | null;
  zones: Record<string, number>;
  overall: Overall | null;
  scan_id: number;
  trigger: string;
  status: ScanStatus;
  price_ngn: number;
}

export interface History {
  planted_on: string;
  typical: [string, number][];
  scans: HistoryPoint[];
  spent_ngn: number;
}

export interface Budget {
  id: number;
  cap_ngn: number;
  balance_ngn: number;
  status: "awaiting_funding" | "active" | "closed";
  funding_payment: Payment | null;
}

export interface Caretaker {
  id: number;
  name: string | null;
  phone: string;
  has_wallet: boolean;
}

export interface PestInfo {
  name: string;
  name_ha: string;
  kind: string;
  signs: string;
  checks: string;
}

export interface Alert {
  id: number;
  crop: string;
  lon: number;
  lat: number;
  radius_km: number;
  fields_weakened: number;
  fields_total: number;
  summary: string | null;
  likely_pest: PestInfo | null;
  my_field_ids: number[];
  created_at: string;
}

export interface Crop {
  key: string;
  name: string;
  name_ha: string;
  seasons: ("rainy" | "dry")[];
  days_to_harvest: number;
}

export interface AppConfig {
  payment: { rail: "fiber"; pubkey: string | null; peer: string; currency: string };
  naira_per_ckb: number;
  price_per_hectare_ngn: number;
  min_scan_price_ngn: number;
  demo_mode: boolean;
  crops: Crop[];
}

export interface PestEntry {
  id?: number;
  crop: string;
  name: string;
  name_ha: string;
  kind: "pest" | "disease" | "weed";
  months: number[];
  region: string;
  signs: string;
  checks: string;
  active: boolean;
}

export interface AdminOverview {
  farmers: number;
  fields: number;
  hectares: number;
  auto_scan_fields: number;
  week: { scans: Record<string, number>; revenue_ngn: number; payments: number; avg_settle_ms: number | null; paid_out_ngn: number };
  field_points: { id: number; name: string; crop: string; hectares: number; lon: number; lat: number }[];
  queue: Record<string, number>;
}
