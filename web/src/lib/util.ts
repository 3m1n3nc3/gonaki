import type { PaymentStatus } from "./types";

export const CKB_RPC_URL = process.env.NEXT_PUBLIC_CKB_RPC_URL ?? "https://testnet.ckb.dev/";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Text colour for a payment status in lists. */
export const PAYMENT_TONE: Partial<Record<PaymentStatus, string>> = {
  paid: "text-healthy",
  failed: "text-stressed",
  unknown: "text-[#8A4B06]",
};
