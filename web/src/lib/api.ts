import type {
  AdminOverview, Alert, AppConfig, Budget, Caretaker, Field, History, Page, Payment, PestEntry, Quote, Scan, User,
} from "./types";
import { sleep } from "./util";

const TOKEN_KEY = "gonaki.token";
const CONFIRM_TRIES = 10;
const CONFIRM_GAP_MS = 3000;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Talks to the Gonaki API with the signed-in user's session token. */
export class Api {
  constructor(private base: string) {}

  get token(): string | null {
    return storage()?.getItem(TOKEN_KEY) ?? null;
  }

  set token(value: string | null) {
    const store = storage();
    if (value) store?.setItem(TOKEN_KEY, value);
    else store?.removeItem(TOKEN_KEY);
  }

  imageUrl(path: string): string {
    return this.base + path;
  }

  sendCode = (phone: string) => this.post<{ phone: string; demo_code: string | null }>("/auth/code", { phone });
  verify = (phone: string, code: string, lang: string) =>
    this.post<{ token: string; user: User }>("/auth/verify", { phone, code, lang });
  me = () => this.get<User>("/me");
  updateMe = (body: Partial<Pick<User, "name" | "lang" | "fiber_pubkey">>) => this.request<User>("PATCH", "/me", body);
  config = () => this.get<AppConfig>("/config");

  fields = (beforeId?: number) => this.get<Page<Field>>("/fields", { before_id: beforeId });
  field = (id: number) => this.get<Field>(`/fields/${id}`);
  createField = (body: object) => this.post<Field>("/fields", body);
  updateField = (id: number, body: object) => this.request<Field>("PATCH", `/fields/${id}`, body);
  deleteField = (id: number) => this.request<void>("DELETE", `/fields/${id}`);
  quote = (id: number) => this.get<Quote>(`/fields/${id}/quote`);
  buyScan = (id: number) => this.post<Scan>(`/fields/${id}/scans`);
  scans = (id: number, beforeId?: number) => this.get<Page<Scan>>(`/fields/${id}/scans`, { before_id: beforeId });
  history = (id: number) => this.get<History>(`/fields/${id}/history`);
  budget = (id: number) => this.get<Budget | null>(`/fields/${id}/budget`);
  startBudget = (id: number, capNgn: number, days: number) =>
    this.post<Budget>(`/fields/${id}/budget`, { cap_ngn: capNgn, auto_scan_days: days });
  stopBudget = (id: number) => this.request<Payment | null>("DELETE", `/fields/${id}/budget`);
  caretakers = (id: number) => this.get<Caretaker[]>(`/fields/${id}/caretakers`);
  invite = (id: number) => this.post<{ token: string; expires_at: string }>(`/fields/${id}/invites`);
  removeCaretaker = (id: number, userId: number) => this.request<void>("DELETE", `/fields/${id}/caretakers/${userId}`);
  acceptInvite = (token: string) => this.post<Field>(`/invites/${token}/accept`);

  scan = (id: number) => this.get<Scan>(`/scans/${id}`);
  payments = (beforeId?: number) => this.get<Page<Payment>>("/payments", { before_id: beforeId });
  confirm = (id: number, settleMs?: number) => this.post<Payment>(`/payments/${id}/confirm`, { settle_ms: settleMs ?? null });

  /** Asks Gonaki to confirm a payment the app has sent, retrying through slow settlement and network errors. */
  async confirmSent(id: number, settleMs: number, tries = CONFIRM_TRIES): Promise<Payment | null> {
    for (let attempt = 0; attempt < tries; attempt++) {
      const payment = await this.confirm(id, settleMs).catch(() => null);
      if (payment && payment.status !== "pending") return payment;

      await sleep(CONFIRM_GAP_MS);
    }

    return null;
  }
  alerts = (beforeId?: number) => this.get<Page<Alert>>("/alerts", { before_id: beforeId });

  adminOverview = () => this.get<AdminOverview>("/admin/overview");
  adminScans = (status?: string, beforeId?: number) => this.get<Page<Scan>>("/admin/scans", { status, before_id: beforeId });
  adminPayments = (beforeId?: number) => this.get<Page<Payment>>("/admin/payments", { before_id: beforeId });
  adminOutbreaks = (beforeId?: number) => this.get<Page<Alert>>("/admin/outbreaks", { before_id: beforeId });
  runScheduled = () => this.post<{ fields_due: number }>("/admin/run-scheduled");
  setRate = (nairaPerCkb: number) => this.request<{ naira_per_ckb: number }>("PUT", "/admin/settings/rate", { naira_per_ckb: nairaPerCkb });
  pests = (crop?: string) => this.get<PestEntry[]>("/admin/pest-calendar", { crop });
  savePest = (entry: PestEntry) =>
    entry.id ? this.request<PestEntry>("PUT", `/admin/pest-calendar/${entry.id}`, entry) : this.post<PestEntry>("/admin/pest-calendar", entry);

  private get<T>(path: string, query?: Record<string, string | number | undefined>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    const search = params.toString();

    return this.request<T>("GET", search ? `${path}?${search}` : path);
  }

  private post<T>(path: string, body?: object) {
    return this.request<T>("POST", path, body ?? {});
  }

  private async request<T>(method: string, path: string, body?: object): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.token) headers.authorization = `Bearer ${this.token}`;

    const response = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });

    if (response.status === 401) this.token = null;
    if (!response.ok) {
      const detail = await response.json().then((d) => d.detail, () => null);
      const message = typeof detail === "string" ? detail : Array.isArray(detail) ? detail[0]?.msg : null;
      throw new ApiError(response.status, message ?? "Something went wrong. Try again.");
    }
    if (response.status === 204) return undefined as T;

    return response.json();
  }
}

export const api = new Api(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000");
