# Architecture

```
 Phone (installable web app on Cloudflare)
 ├─ Farmer app + admin dashboard (Next.js, Tailwind, MapLibre)
 ├─ In-app Fiber node (fiber-js, IndexedDB)  ──wss──┐
 └─ Wallet tab (JoyID via CCC) signs funding txs    │
            │ HTTPS (JSON API)                      │ Fiber P2P
            ▼                                       ▼
 Railway ┌───────────────┐   JSON-RPC + biscuit  ┌──────────────┐
         │  api (FastAPI)│──────────────────────▶│ fiber (fnn)  │──▶ CKB testnet
         └──────┬────────┘                       └──────────────┘
                │ SQL                                   ▲
         ┌──────▼────────┐                              │
         │ Postgres +    │◀──────┐                      │
         │ PostGIS       │       │ jobs (SKIP LOCKED)   │
         └───────────────┘  ┌────┴─────────┐            │
                            │ worker       │────────────┘ (invoice checks, keysend)
                            │ scans, AI,   │──▶ Sentinel-2 COGs (public S3 bucket)
                            │ alerts       │──▶ Claude API (reports)
                            └──────────────┘
```

## Services

| Service | Code | Start command |
|---|---|---|
| web | `web/` | Cloudflare build of the Next.js app |
| api | `backend/` | `gonaki-api` |
| worker | `backend/` | `gonaki-worker` |
| fiber | `fiber/` | Docker image built from `fiber/Dockerfile` |
| db | Railway PostgreSQL with the PostGIS extension | |

The API and worker are one Python package with two entry points, so they share models, the satellite pipeline, the payment layer and the report generator.

## Data flow for one paid scan

1. The app asks the API what a scan would cost. The API looks for the newest clear Sentinel-2 picture of the field and prices the scan by the field's size.
2. The API asks the Fiber node for an invoice and returns it.
3. The in-app Fiber node pays the invoice over the owner's channel.
4. The API (or the worker, if the app goes offline) sees the invoice as `Paid` and queues a scan job.
5. The worker reads only the pixels inside the field from the cloud-optimised GeoTIFFs, computes the health map (NDVI), compares it with the previous scan and the crop calendar, and stores the result.
6. The worker asks Claude for the report in Hausa and English and stores it.
7. If there's no clear picture when the owner asks for a scan, no invoice is created, so they pay nothing.

## Scheduled work

The worker runs a small scheduler next to its job loop:

- auto-scans that are due (each field's own interval, spent from its prepaid season budget),
- invoice reconciliation for payments the app did not confirm,
- outbreak detection: nearby fields of the same crop that weakened together in the last seven days.

After each finished scan the worker also pays the field's caretakers a bonus from the season budget when a patch flagged in the previous scan has recovered.

The admin dashboard has a "Scan all auto-scan fields now" button that queues the same work immediately.

## Payments behind one interface

All money movement goes through `gonaki.payments.PaymentService`, which talks to a `PaymentRail`. `CheckoutService` decides what a settled, lapsed or refused payment means for scans and budgets, and is the one place refunds are issued. The Fiber rail is the only rail. Keeping the interface narrow (quote, invoice, status, send) keeps Fiber details out of the scan and budget logic.

## What's real and what's a stand-in

| Part | State |
|---|---|
| Fiber channel, per-scan invoices, keysend bonuses and refunds | Live on CKB testnet |
| Sentinel-2 imagery and health maps | Live, from the public `sentinel-cogs` bucket |
| AI reports | Live, Claude API |
| Phone sign-in code | Stand-in: in demo mode the code shows on screen instead of arriving by SMS |
| Naira price of CKB | A fixed rate the admin sets, not a live market price |
| Hausa text | A draft that still needs checking by a native speaker |
| Read-aloud | Uses the phone's own text-to-speech voice |
