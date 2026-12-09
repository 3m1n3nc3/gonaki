# Deploying Gonaki

Everything except the web app runs in one Railway project on CKB testnet. The web app runs on Cloudflare.

| Railway service | Source | Start | Notes |
|---|---|---|---|
| `postgis` | Railway's PostGIS template | | The standard Railway Postgres image has no PostGIS |
| `fiber` | `fiber/` (Dockerfile) | image entrypoint | Volume at `/fiber`, public domain on port 8228 |
| `api` | `backend/` (Dockerfile) | `gonaki-api` | Pre-deploy command `gonaki-migrate`, public domain |
| `worker` | `backend/` (Dockerfile) | `gonaki-worker` | No public domain |

## 1. Database

Add the PostGIS template to the project. The API and worker read its connection string as `DATABASE_URL`; a plain `postgresql://` URL is accepted.

## 2. Fiber node

1. Create a key pair for RPC tokens: `pip install biscuit-python`, then `python fiber/scripts/biscuit_token.py keypair`. Keep the private key outside Railway.
2. Create the `fiber` service from the `fiber/` directory and mount a Railway volume at `/fiber`. The volume is declared only on the service, since Railway rejects `VOLUME` in Dockerfiles.
3. Set its variables:

   | Variable | Value |
   |---|---|
   | `GONAKI_CKB_SECRET_KEY` | Hex key of the node's CKB wallet (first start only) |
   | `FIBER_SECRET_KEY_PASSWORD` | Any strong password; encrypts the key on the volume |
   | `RPC_BISCUIT_PUBLIC_KEY` | The `ed25519/…` public key from step 1 |
   | `GONAKI_PUBLIC_HOST` | The service's public domain, for example `fiber-production.up.railway.app` |

4. Give the service a public domain that targets port 8228. Browsers reach the node there over `wss`. Never expose port 8227 (RPC).
5. Find the wallet's testnet address with `ckb-cli util key-info --privkey-path <file holding the key>`. Fund it from the testnet faucet in several separate transfers of at least 400 CKB, so concurrent channel opens each find their own cell (see [`fiber/README.md`](../fiber/README.md#wallet-cells)).
6. Mint an RPC token for the backend: `FIBER_BISCUIT_PRIVATE_KEY=… python fiber/scripts/biscuit_token.py token --days 90`. Renew it before it expires.

## 3. API and worker

Create both services with root directory `/backend` and the start commands in the table. Railway builds them from `backend/Dockerfile`, which installs the `gonaki` package and its console scripts. Give the API `gonaki-migrate` as its pre-deploy command, which applies migrations and seeds the pest calendar before each deploy. Both services need the same variables, so set them once as shared variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Reference to the PostGIS service's `DATABASE_URL` |
| `JWT_SECRET` | A long random string |
| `DEMO_MODE` | Leave at the default `true`: the sign-in code is shown on screen, and no SMS sender exists yet |
| `ADMIN_PHONES` | Comma-separated admin phone numbers, for example `+2348030000000` |
| `CORS_ORIGINS` | Comma-separated web app origins: the custom domain and `https://gonaki-web.<your-subdomain>.workers.dev` |
| `CORS_ORIGIN_REGEX` | Optional. Origins matched by pattern, for Cloudflare preview URLs, for example `https://[a-z0-9-]+-gonaki-web\.<your-subdomain>\.workers\.dev` |
| `FIBER_RPC_URL` | `http://fiber.railway.internal:8227` |
| `FIBER_RPC_TOKEN` | The token from step 2.6 |
| `FIBER_PUBLIC_PEER` | `/dns4/<GONAKI_PUBLIC_HOST>/tcp/443/wss/p2p/<node peer id>` |
| `ANTHROPIC_API_KEY` | Claude API key. Without it, scans still work but every report is marked failed, unless reports use Workers AI (see below) |
| `NGN_PER_CKB` | Starting naira price of one CKB; admins can change it later |

The node announces this exact address in the `addresses` field of its `node_info` RPC once `GONAKI_PUBLIC_HOST` is set.

### Report provider

The worker writes AI reports with Claude by default. For testing on Cloudflare Workers AI's free tier instead, add these shared variables alongside the others:

| Variable | Value |
|---|---|
| `REPORT_PROVIDER` | `workers_ai` (default `anthropic`) |
| `CLOUDFLARE_ACCOUNT_ID` | The account ID shown in the Cloudflare dashboard under **Workers AI** |
| `CLOUDFLARE_API_TOKEN` | A Workers AI API token, created as below |
| `WORKERS_AI_MODEL` | Optional. Defaults to `@cf/meta/llama-3.3-70b-instruct-fp8-fast`; the model must support [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/) |
| `REPORT_MODEL` | Optional. The Claude model used when `REPORT_PROVIDER` is `anthropic` (default `claude-opus-5-5`) |

To create the token, open **Workers AI** in the Cloudflare dashboard, select **Use REST API**, then **Create a Workers AI API Token**. Copy the token and the account ID shown on that page. A token made by hand instead needs both **Workers AI - Read** and **Workers AI - Edit**.

On Railway, a shared variable reaches a service only through a service variable that references it, for example `CLOUDFLARE_API_TOKEN=${{shared.CLOUDFLARE_API_TOKEN}}`. Only the worker writes reports, so the worker is the service that needs these references; redeploy it after changing them. An unknown `REPORT_PROVIDER` value, or missing credentials, marks every report failed as not configured.

The free tier gives 10,000 Neurons a day and resets at 00:00 UTC. One report with Llama 3.3 70B uses roughly 300–500 Neurons, so expect about 20–30 reports a day. Once the allowance is spent, Workers AI refuses further requests and each new report is marked failed without retrying; the reason is saved in the report's `error` column, while the app shows its usual "report failed" message. Reports from Workers AI are noticeably weaker than Claude's, especially in Hausa, so switch back to `anthropic` for the demo.

## 4. Web app

The web app in `web/` is a static Next.js export served by Cloudflare Workers static assets (`web/wrangler.jsonc`). It is built with two variables, which are baked into the bundle at build time:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | The API service's public URL, for example `https://api-production.up.railway.app` |
| `NEXT_PUBLIC_CKB_RPC_URL` | Optional. CKB testnet RPC for the in-app node and the wallet tab; defaults to `https://testnet.ckb.dev/` |

Deploy it from the Cloudflare dashboard with Workers Builds, which also redeploys on every push to `main`:

1. Go to **Workers & Pages** and select **Create application**. Pick **GitHub**, sign in, and choose `3m1n3nc3/gonaki`.
2. Set up the build:

   | Setting | Value |
   |---|---|
   | Project name | `gonaki-web` (must match `name` in `web/wrangler.jsonc`) |
   | Path (under Advanced settings) | `web` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy` |
   | Build variables | `NEXT_PUBLIC_API_URL`, optionally `NEXT_PUBLIC_CKB_RPC_URL`, and `NODE_VERSION` = `22` |

3. Deploy. Workers Builds installs the dependencies (which copies fiber-js into `public/fiber-js.js`), builds the static export into `out/`, and serves it with the headers in `public/_headers`.
4. The app is live at `https://gonaki-web.<your-subdomain>.workers.dev`. To use your own domain, open the Worker's **Settings** > **Domains & Routes** and add a custom domain on a zone in the same account.

The production branch is the repository's default branch, `main`; change it under **Settings** > **Build** > **Branch control**. Build variables live under **Settings** > **Build** > **Build Variables and Secrets** and only take effect on the next build: retry the latest one from **View build history** on the **Deployments** tab, or push a commit.

Pushes to other branches build a Worker Preview with `npx wrangler preview`, which needs the `previews` block in `web/wrangler.jsonc` and Wrangler 4.135 or later. Preview builds take their settings from the Worker's **Previews Base** build settings, so set `NEXT_PUBLIC_API_URL` and `NODE_VERSION` there as well.

To deploy from a machine instead, run `npm ci` and then `NEXT_PUBLIC_API_URL=https://… npm run deploy` in `web/`; Wrangler asks you to log in to Cloudflare.

Then set `CORS_ORIGINS` on Railway to every origin the app is served from (the custom domain and `https://gonaki-web.<your-subdomain>.workers.dev`), and `CORS_ORIGIN_REGEX` to a pattern for the preview URLs Cloudflare builds for branches and pull requests.

`web/public/_headers` makes every page cross-origin isolated, which the in-app Fiber node (WebAssembly with threads) needs. `/joyid/` is left out of isolation because JoyID signs in a popup; that tab and the app talk over a `BroadcastChannel`. Admins sign in at `/welcome/` with a phone number listed in `ADMIN_PHONES` and then open `/admin/`.

## 5. Check it

- `GET /health` on the API answers `{"ok": true}`.
- `GET /config` shows the node's `pubkey`. A `null` pubkey means the API can't reach the node: check `FIBER_RPC_URL` and the token.
- The worker logs `worker started`, and every five minutes queues reconciliation, due auto-scans and outbreak detection.
- The web app's `/fields/` page loads, and the Wallet tab shows "Starting your Fiber wallet…" and then the channel state. If it says the browser can't run the Fiber wallet, the isolation headers are missing.
- From a machine with a second Fiber node that has a channel to Gonaki, `backend/scripts/fiber_e2e.py` runs the paid flow end to end.
