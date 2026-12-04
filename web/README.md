# Gonaki web app

The farmer app and the admin dashboard: a Next.js static export with Tailwind, served by Cloudflare. Each farmer runs their own Fiber node in the browser ([fiber-js](https://www.npmjs.com/package/@nervosnetwork/fiber-js)), funded by their CKB wallet through the JoyID tab at `/joyid/`.

## Run locally

Start the API (see [`backend/README.md`](../backend/README.md)), then:

```sh
npm install                  # also copies fiber-js into public/fiber-js.js
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run build
npx wrangler dev --port 3000
```

`wrangler dev` serves `out/` with the headers in `public/_headers`. The in-app Fiber node needs them, so `next dev` alone can't run payments.

| Path | Screen |
|---|---|
| `/welcome/` | Language, phone and code sign-in |
| `/fields/`, `/fields/new/` | Fields list, and adding a field by outline or pin |
| `/scan/`, `/map/`, `/report/`, `/history/` | Paying for a scan, the health map, the AI report and the season so far |
| `/auto/`, `/caretakers/` | Automatic scans with a season budget, and caretakers with their recovery bonus |
| `/alerts/`, `/wallet/`, `/topup/` | Outbreak alerts, the channel and payments, and opening a channel |
| `/join/` | A caretaker accepting an invite |
| `/joyid/` | The wallet tab that signs channel funding with JoyID |
| `/admin/` | Overview, scans, payments, outbreak map and pest calendar |

Deploying is covered in [`docs/deploy.md`](../docs/deploy.md#4-web-app).
