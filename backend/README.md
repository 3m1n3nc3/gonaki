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
| `gonaki/jobs.py` | Postgres job queue (`FOR UPDATE SKIP LOCKED`) |

## Local setup

```bash
pip install -e '.[dev]'
export DATABASE_URL=postgresql+psycopg://gonaki:gonaki@localhost:5432/gonaki   # PostGIS required
gonaki-migrate
pytest                              # unit tests
GONAKI_NETWORK_TESTS=1 pytest       # also reads real Sentinel-2 data
```
