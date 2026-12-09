# Gonaki backend

One Python package, `gonaki`, with two services on Railway:

- `gonaki-api`: the FastAPI app the web app talks to.
- `gonaki-worker`: scans, AI reports, payment reconciliation, auto-scans and outbreak detection, fed by a job queue in Postgres.

`gonaki-migrate` applies the SQL files in `gonaki/db/migrations` and seeds the regional pest calendar.

## Layout

| Module | What it does |
|---|---|
| `gonaki/core/geo.py` | Field outlines, area and the Sentinel-2 tile that holds them |
| `gonaki/core/sentinel.py` | Lists scenes from the public `sentinel-cogs` bucket, reads just the field's pixels, skips partial and cloudy scenes using the scene classification band |
| `gonaki/core/crops.py` | Crop calendars for northern Nigeria, so a harvest dip isn't read as stress |
| `gonaki/core/health.py` | Health classes, change since the last scan, where in the field a problem sits, and the map images |
| `gonaki/core/pricing.py` | Scan price by area, naira to CKB |
| `gonaki/core/pests.py` | Default regional pest and disease calendar |
| `gonaki/services/scans.py` | Quotes a scan and turns a paid scan into a stored health map |
| `gonaki/services/checkout.py` | Sells scans and season budgets, and turns settled payments into scan jobs |
| `gonaki/services/budgets.py` | Season budget ledger for auto-scans and caretaker bonuses |
| `gonaki/services/bonuses.py` | Pays caretakers when a flagged patch recovers |
| `gonaki/services/outbreaks.py` | Finds nearby fields of the same crop that weakened in the same week |
| `gonaki/payments/` | `PaymentService` and the `PaymentRail` interface, with the Fiber rail |
| `gonaki/reports/generator.py` | Bilingual AI field reports |
| `gonaki/reports/providers.py` | Report model providers: Claude (default) and Cloudflare Workers AI |
| `gonaki/api/` | FastAPI routes for farmers and the admin dashboard |
| `gonaki/worker/` | Job loop and scheduler |
| `gonaki/jobs.py` | Postgres job queue (`FOR UPDATE SKIP LOCKED`) |

## Environment

The API and worker read the same variables. [docs/deploy.md](../docs/deploy.md) shows how to set them on Railway.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL with PostGIS; plain `postgres://` URLs are accepted |
| `JWT_SECRET` | Signs session and map image tokens |
| `DEMO_MODE` | `true` shows the sign-in code on screen instead of sending an SMS |
| `ADMIN_PHONES` | Comma-separated phone numbers that get the admin dashboard |
| `CORS_ORIGINS` | Comma-separated web app origins |
| `CORS_ORIGIN_REGEX` | Optional pattern for more web app origins, such as Cloudflare preview URLs |
| `FIBER_RPC_URL` | Gonaki node RPC over the private network, for example `http://fiber.railway.internal:8227` |
| `FIBER_RPC_TOKEN` | Biscuit token from `fiber/scripts/biscuit_token.py` |
| `FIBER_PUBLIC_PEER` | The node's public `wss` multiaddr that in-app nodes dial |
| `REPORT_PROVIDER` | `anthropic` (default) or `workers_ai` |
| `ANTHROPIC_API_KEY` | Claude API key for the AI reports |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Workers AI credentials when `REPORT_PROVIDER` is `workers_ai` |
| `WORKERS_AI_MODEL` | Workers AI model (default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`) |
| `NGN_PER_CKB` | Starting naira price of one CKB; the admin can change it |
| `SCHEDULER_INTERVAL_SECONDS` | How often the worker queues scheduled work (default 300) |

## Local setup

```bash
pip install -e '.[dev]'
export DATABASE_URL=postgresql+psycopg://gonaki:gonaki@localhost:5432/gonaki   # PostGIS required
gonaki-migrate
pytest                              # unit tests
GONAKI_NETWORK_TESTS=1 pytest       # also reads real Sentinel-2 data
gonaki-api                          # http://localhost:8000
gonaki-worker
```

`scripts/fiber_e2e.py` runs the paid flow against a running API and a second local Fiber node that plays the customer: sign in, buy and pay a scan, fund a season budget, then stop auto-scans and receive the refund.
