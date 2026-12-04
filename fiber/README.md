# Gonaki Fiber node

One `fnn` 0.10.1 node on CKB testnet. Every customer channel ends here.

## What the image does

`entrypoint.sh` runs before the upstream `fnn` entrypoint and:

1. writes `ckb/key` from `GONAKI_CKB_SECRET_KEY` on first start (fnn encrypts it with `FIBER_SECRET_KEY_PASSWORD`),
2. installs `config.yml` (the bundled testnet config, plus `store_sync_writes: true` because this node holds customers' channels),
3. requires biscuit auth and binds the RPC on all interfaces so the API can reach it over Railway's private network,
4. announces the public `wss` address when `GONAKI_PUBLIC_HOST` is set, so in-browser Fiber nodes can dial it.

Fiber P2P listens on TCP 8228 and on WebSocket on the same port. Railway's public domain terminates TLS and forwards to 8228, which gives browsers the `wss` address they need. The RPC on 8227 is never exposed publicly.

## Environment

| Variable | Required | Purpose |
|---|---|---|
| `GONAKI_CKB_SECRET_KEY` | First start | Hex secp256k1 key of the node's CKB wallet. Fund its address from the testnet faucet. Once the key is on the volume the variable can be removed. |
| `FIBER_SECRET_KEY_PASSWORD` | Yes | Encrypts the key at rest on the volume. |
| `RPC_BISCUIT_PUBLIC_KEY` | Yes | `ed25519/…` public key that verifies RPC tokens. |
| `GONAKI_PUBLIC_HOST` | In production | Public hostname, for example `fiber-production.up.railway.app`. |
| `FIBER_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT` | No | CKB (in shannons) Gonaki adds to each accepted channel. Defaults to 300 CKB: about 100 CKB of it is locked as channel reserve and the rest is what Gonaki can send into that channel. Setting it to 0 turns auto-accept off entirely. |
| `CKB_NODE_RPC_URL` | No | Overrides the CKB RPC in `config.yml` (`https://testnet.ckb.dev/`). |

Mount a volume at `/fiber`. The channel database lives there.

## Wallet cells

Each channel Gonaki accepts spends a cell from the node's wallet for its 300 CKB contribution. Two customers opening channels at the same moment can pick the same cell, and one of the funding transactions fails. Keep the wallet split into many cells of at least 400 CKB each (for example, send the faucet funds to the node's address in several separate transfers) so concurrent opens each find their own.

## RPC tokens

```bash
pip install biscuit-python
python scripts/biscuit_token.py keypair
FIBER_BISCUIT_PRIVATE_KEY=ed25519-private/… python scripts/biscuit_token.py token --days 90
```

The token grants only what the backend uses: node and peer info, channel listing, invoices, and payments. It cannot open, accept or close channels. Set it as `FIBER_RPC_TOKEN` on the API and worker.

## Run locally

```bash
docker build -t gonaki-fiber fiber
docker run --rm -p 127.0.0.1:8227:8227 -p 127.0.0.1:8228:8228 -v gonaki-fiber:/fiber \
  -e GONAKI_CKB_SECRET_KEY=… -e FIBER_SECRET_KEY_PASSWORD=… -e RPC_BISCUIT_PUBLIC_KEY=ed25519/… \
  gonaki-fiber
```

If Docker Hub rate-limits you, build with `--build-arg FIBER_IMAGE=mirror.gcr.io/nervos/fiber:0.10.1`.
