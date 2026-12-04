# Gonaki

Gonaki lets farm owners across northern Nigeria see the health of their fields from space, a few naira per scan, paid instantly over [Fiber](https://github.com/nervosnetwork/fiber). No subscription, no drone, and no risky trip to the farm.

*Gona* is Hausa for farm.

## How it works

1. A farm owner opens the Gonaki web app on their phone, picks Hausa or English, and connects their CKB wallet (for example JoyID).
2. Their wallet funds a Fiber payment channel between an in-app Fiber node (fiber-js, running in the browser) and Gonaki's Fiber node. The channel holds the season's scan money. The owner can close it at any time and the unspent balance returns to their wallet.
3. They draw a field on the map and tell Gonaki the crop and planting date.
4. Each scan costs a few naira, paid from the channel in about a second. Gonaki fetches the newest clear Sentinel-2 image, builds a health map of the field, and compares it with earlier scans.
5. An AI report explains what changed, in Hausa and English, with likely causes drawn from the crop calendar and the regional pest and disease calendar. It never states a certain diagnosis.
6. Optional extras: automatic scans every few days under a spending cap, outbreak alerts when nearby fields of the same crop weaken together, and a bonus paid over Fiber to the farm's caretaker when a flagged patch recovers.

## Fiber in Gonaki

Every payment in Gonaki moves over Fiber:

| Flow | From | To | How |
|---|---|---|---|
| Channel top-up | Owner's CKB wallet | Owner's in-app Fiber node ↔ Gonaki node | `open_channel_with_external_funding`, signed by the owner's wallet |
| Pay per scan | Owner's in-app node | Gonaki node | Invoice from `new_invoice`, paid with `send_payment` |
| Auto-scan budget | Owner's in-app node | Gonaki node | One invoice for the season's cap, spent scan by scan |
| Caretaker bonus | Gonaki node | Caretaker's in-app node | Keysend, deducted from the owner's budget |
| Refund of unused budget | Gonaki node | Owner's in-app node | Keysend |
| Close | Channel | Owner's CKB wallet | Cooperative `shutdown_channel` |

Gonaki runs a single Fiber node. Customers never trust Gonaki with their keys: the in-app node is non-custodial and the funding wallet signs every channel it opens. Details are in [docs/fiber.md](docs/fiber.md).

## Repository layout

| Path | What it is | Runs on |
|---|---|---|
| [`web/`](web) | Next.js + Tailwind installable web app (farmer app and admin dashboard) | Cloudflare |
| [`backend/`](backend) | Python package `gonaki`: the API, the worker and the shared core (satellite pipeline, crop calendars, payments, AI reports) | Railway (API and worker services) |
| [`fiber/`](fiber) | Gonaki's Fiber node image and config | Railway (Fiber service) |
| [`docs/`](docs) | Architecture, Fiber design and [deployment](docs/deploy.md) | |

PostgreSQL with PostGIS also runs on Railway.

## Status

Built for the Nervos "Show Me the Use Case" Fiber hackathon (December 2026). Runs on CKB testnet. See [docs/architecture.md](docs/architecture.md) for what is live and what is mocked.
