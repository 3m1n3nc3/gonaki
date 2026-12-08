import type { Payment, PaymentStatus, Report, Scan, ScanStatus } from "@/lib/types";

/** Plain-English names for the status values the admin tables show. */
export const SCAN_STATUS: Record<ScanStatus, string> = {
  awaiting_payment: "Waiting for payment",
  queued: "Waiting to start",
  processing: "In progress",
  done: "Done",
  failed: "Failed",
  no_clear_image: "No clear picture",
  cancelled: "Cancelled",
};

export const SCAN_TRIGGER: Record<Scan["trigger"], string> = {
  manual: "Farmer",
  auto: "Automatic",
  admin: "Admin",
};

export const PAYMENT_STATUS: Record<PaymentStatus, string> = {
  queued: "About to send",
  sending: "Sending",
  pending: "Waiting",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
  unknown: "Being checked",
};

export const PAYMENT_PURPOSE: Record<Payment["purpose"], string> = {
  scan: "Scan",
  budget: "Season budget",
  bonus: "Caretaker bonus",
  refund: "Refund",
};

export const SEVERITY: Record<NonNullable<Report["severity"]>, string> = {
  ok: "Fine",
  watch: "Keep an eye on it",
  urgent: "Urgent",
};

export const REPORT_STATUS: Record<Report["status"], string> = {
  pending: "Being written",
  done: "Ready",
  failed: "Failed",
};
