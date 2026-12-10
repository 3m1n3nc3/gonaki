# How Gonaki uses Fiber

Gonaki sells one thing: a satellite scan of a field, for a few hundred naira. Nobody wants a subscription for a field they check twice a month. Fiber channels settle a ₦300 payment in about a second for no fee, so pay-per-scan works.

## Nodes

- **Gonaki node.** One `fnn` node (see [`fiber/`](../fiber)). It issues invoices, receives scan payments, and sends refunds and caretaker bonuses. Its RPC is private and protected by a biscuit token.
- **In-app node.** Each customer runs a non-custodial Fiber node inside the web app with `@nervosnetwork/fiber-js` (WASM). Its keys and channel state stay in the browser.

Gonaki doesn't run a node for each customer and never holds their keys.

## Opening a channel (top-up)

1. The in-app node starts without a CKB key.
2. The customer connects their own CKB wallet (JoyID through CCC).
3. The in-app node calls `open_channel_with_external_funding` towards the Gonaki node, with the wallet's lock as both funding and shutdown script. It returns an unsigned funding transaction.
4. The wallet signs it without changing its structure (the transaction hash must not change) and the in-app node submits it with `submit_signed_funding_tx`.
5. The Gonaki node auto-accepts and adds 300 CKB of its own. About 100 CKB of that is locked as channel reserve; the rest lets Gonaki pay back into the channel.

Each side of a channel keeps about 100 CKB as reserve, so the customer can spend what they fund above that. The reserve comes back on close.

fiber-js needs a cross-origin isolated page (COOP `same-origin` + COEP `require-corp`), and that isolation breaks the popup JoyID uses to return a signature. The app therefore opens the wallet in a second, non-isolated tab and the two tabs talk over `BroadcastChannel`, resending until the other side acknowledges, because phones pause background tabs. The app opens that tab itself when the user taps Connect or Add (`/joyid/?for=connect` or `?for=sign`), and the tab closes itself once it is connected or the app has confirmed the signature. Only the newest wallet tab takes sign requests; an older tab that is mid-signing keeps the request and the newer one steps aside.

## Paying for a scan

1. The API creates an invoice on the Gonaki node (`new_invoice`) for the scan's price in CKB, converted from naira at the moment of the quote.
2. The in-app node pays it (`send_payment` with the invoice).
3. The app tells the API the payment succeeded. The API checks `get_invoice` until the status is `Paid` (it moves Open → Received → Paid within about 200 ms of the payer seeing success, so the API waits up to three seconds) and then queues the scan. The worker also reconciles open invoices in case the app closes mid-payment.

If no clear image exists for the field, no invoice is created, so a cloudy week costs nothing.

## Auto-scans and caretaker bonuses

The Gonaki node can't pull money from a channel, and the customer's in-app node is only online while the app is open. So automatic scans use a season budget:

1. The owner sets a spending cap. The app pays it as one invoice.
2. Each automatic scan, and each caretaker bonus, is recorded against that budget in Gonaki's ledger.
3. Caretaker bonuses go out from the Gonaki node by keysend to the caretaker's own in-app node.
4. Whatever is left when the owner turns auto-scans off or the season ends is refunded by keysend into the owner's channel.

Every keysend is recorded as a queued payment in the same database transaction as the ledger entry that owes it. The worker marks it as sending and commits before calling `send_payment`, so a retried job never pays twice. If the node gives no answer the payment is marked unknown for follow-up rather than failed, because the money may have moved. A refused keysend puts the money back in the budget. A settled invoice with nothing left to pay for (a replaced budget, a deleted field) is refunded to the payer at the amount they paid.

## Rough edges the app works around

- A browser node also connects to public peers it learns about through gossip. The app pins the Gonaki node's public key and never assumes the first peer is Gonaki.
- Mobile browsers drop the WebSocket connection when the tab goes to the background. The app reconnects to the Gonaki node before every payment.
- Channel state lives only in the browser's IndexedDB. The app warns before the customer clears site data and offers a cooperative close to get the balance back to their wallet.

## Measured on testnet (28–29 November 2026)

| Test | Result |
|---|---|
| Direct channel, 300 payments of 1 CKB and 0.00001 CKB | 300/300, p50 40 ms, no routing fee |
| fiber-js browser node, 50 payments | 50/50, p50 310 ms |
| External funding signed by a separate wallet, 30 payments | 30/30, p50 362 ms, close refunded the wallet in 70 s |
| Real JoyID on a phone in Lagos, node on Railway | Funding tx signed in JoyID, 11/11 payments at 1.0–1.8 s |

Channel open takes about a minute, a cooperative close about two. On-chain fees for both are a fraction of a CKB.
