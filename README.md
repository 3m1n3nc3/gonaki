# Gonaki

Gonaki shows farm owners how their fields are doing, using satellite pictures. Each scan costs a few hundred naira and is paid in about a second over [Fiber](https://github.com/nervosnetwork/fiber). There's no subscription, no drone, and no need to make a risky trip out to the farm. The first pilot runs in northern Nigeria, but it works for any farm.

*Gona* is Hausa for farm.

## Pitch

[Gonaki pitch (PDF)](docs/gonaki-pitch.pdf): the problem, how Gonaki works, why it runs on Fiber, and the northern Nigeria pilot.

## Demo videos

Recorded on the live testnet app. The first one follows a single farmer from sign-up to the admin's view, and the rest cover one part each.

- [Reviewer walkthrough](docs/videos/gonaki-reviewer-walkthrough.mp4) (about 4 minutes)
- [Signing up and adding a field](docs/videos/1-sign-up-and-map-a-field.mp4)
- [Adding money once for the season](docs/videos/2-add-money-once-fiber-channel.mp4)
- [Paying for a scan and reading the report](docs/videos/3-pay-per-scan-and-ai-report.mp4)
- [Scanning automatically from a season budget](docs/videos/4-season-budget-auto-scans.mp4)
- [Bringing in a caretaker](docs/videos/5-caretaker-invite-and-bonus.mp4)
- [Running Gonaki from the admin dashboard](docs/videos/6-admin-dashboard.mp4)

In the recordings, a test key signs in place of a real JoyID account.

## How it works

1. A farm owner opens Gonaki on their phone, picks Hausa or English, and signs in with their phone number.
2. They draw their field on the map, or drop a pin and give its size, and tell Gonaki the crop and when it was planted.
3. They set some money aside for the season from their CKB wallet (for example JoyID). That money sits in a Fiber payment channel between their phone and Gonaki. They can take out whatever is left at any time.
4. When they want to check the field, they tap Scan. The price leaves the channel, Gonaki pulls the newest clear Sentinel-2 picture of the field, and draws a map of where the crop is healthy, weakening or stressed. It also shows what changed since the last scan.
5. A short report in Hausa and English explains what the map shows and what to check on the ground this week. It is written by AI using the crop calendar and the pests and diseases common in the region at that time of year. It never claims to know for sure what is wrong.
6. If the satellite can't get a clear picture (clouds, mostly), the owner doesn't pay.

Owners can also:

- let Gonaki scan the field every few days, paid from a season budget they set once,
- get warned when many nearby fields of the same crop get weaker in the same week, which can mean a pest or disease is spreading,
- reward the person who looks after the farm. When a weak patch from one scan is healthy again in the next, the caretaker gets a bonus straight away over Fiber.

## Fiber in Gonaki

Every payment in Gonaki moves over Fiber:

| Flow | From | To | How |
|---|---|---|---|
| Channel top-up | Owner's CKB wallet | Owner's in-app Fiber node ↔ Gonaki node | `open_channel_with_external_funding`, signed by the owner's wallet |
| Paying for a scan | Owner's in-app node | Gonaki node | Invoice from `new_invoice`, paid with `send_payment` |
| Auto-scan budget | Owner's in-app node | Gonaki node | One invoice for the season's cap, spent scan by scan |
| Caretaker bonus | Gonaki node | Caretaker's in-app node | Keysend, deducted from the owner's budget |
| Refund of unused budget | Gonaki node | Owner's in-app node | Keysend |
| Close | Channel | Owner's CKB wallet | Cooperative `shutdown_channel` |

Gonaki runs one Fiber node. Each farmer runs their own small Fiber node inside the web app, and their wallet signs every channel it opens, so Gonaki never holds anyone's keys. [docs/fiber.md](docs/fiber.md) has the details.

## Repository layout

| Path | What it is | Runs on |
|---|---|---|
| [`web/`](web) | Next.js + Tailwind installable web app (farmer app and admin dashboard) | Cloudflare |
| [`backend/`](backend) | Python package `gonaki`: the API, the worker and the shared core (satellite pipeline, crop calendars, payments, AI reports) | Railway (API and worker services) |
| [`fiber/`](fiber) | Gonaki's Fiber node image and config | Railway (Fiber service) |
| [`docs/`](docs) | Architecture, Fiber design and [deployment](docs/deploy.md) | |

PostgreSQL with PostGIS also runs on Railway.

## Status

Built for the Nervos "Show Me the Use Case" Fiber hackathon in December 2026. It runs on CKB testnet. [docs/architecture.md](docs/architecture.md) lists which parts are real and which are stand-ins for the demo.
