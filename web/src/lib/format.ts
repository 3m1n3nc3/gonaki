const TZ = "Africa/Lagos";

export const naira = (amount: number) => `₦${Math.round(amount).toLocaleString("en-NG")}`;

export const ckb = (amount: number) => `${amount.toLocaleString("en-NG", { maximumFractionDigits: 2 })} CKB`;

export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ }) : "";

export const dayTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";

export const seconds = (ms: number | null | undefined) => (ms == null ? "" : `${(ms / 1000).toFixed(1)} s`);

export const hectares = (ha: number) => `${ha.toFixed(1)} ha`;

/** The hour of day on the farm, 0 to 23. */
export const farmHour = () => Number(new Date().toLocaleString("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: TZ }));
