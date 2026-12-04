import itertools
from datetime import datetime, timedelta, timezone

import httpx

from gonaki.payments.rail import (
    Invoice,
    InvoiceState,
    PaymentOutcomeUnknown,
    PaymentRail,
    PaymentRailError,
    Transfer,
    TransferState,
)

INVOICE_STATES = {
    "Open": InvoiceState.OPEN,
    "Received": InvoiceState.RECEIVED,
    "Paid": InvoiceState.PAID,
    "Expired": InvoiceState.EXPIRED,
    "Cancelled": InvoiceState.CANCELLED,
}
PAYMENT_STATES = {
    "Created": TransferState.PENDING,
    "Inflight": TransferState.PENDING,
    "Success": TransferState.SUCCEEDED,
    "Failed": TransferState.FAILED,
}


class FiberRpc:
    """JSON-RPC client for Gonaki's fnn node, authenticated with a biscuit token."""

    def __init__(self, url: str, token: str, client: httpx.Client | None = None):
        self.url = url
        headers = {"content-type": "application/json"}
        if token:
            headers["authorization"] = f"Bearer {token}"
        self.client = client or httpx.Client(timeout=30, headers=headers, trust_env=False)
        self._ids = itertools.count(1)

    def call(self, method: str, params: dict | None = None):
        body = {"id": next(self._ids), "jsonrpc": "2.0", "method": method, "params": [params] if params is not None else []}

        try:
            response = self.client.post(self.url, json=body)
            response.raise_for_status()
            reply = response.json()
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise PaymentRailError(f"Fiber node unreachable: {exc}") from exc
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code >= 500:
                raise PaymentOutcomeUnknown(f"{method}: Fiber node error {exc.response.status_code}") from exc
            raise PaymentRailError(f"{method}: Fiber node refused the call ({exc.response.status_code})") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise PaymentOutcomeUnknown(f"{method}: no answer from the Fiber node: {exc}") from exc

        if "error" in reply:
            raise PaymentRailError(f"{method}: {reply['error'].get('message', reply['error'])}")

        return reply["result"]


class FiberRail(PaymentRail):
    """Payments over Fiber: invoices for money coming in, keysend for money going out."""

    name = "fiber"

    def __init__(self, rpc: FiberRpc, currency: str, public_peer: str = ""):
        self.rpc = rpc
        self.currency = currency
        self.public_peer = public_peer
        self._pubkey: str | None = None

    def create_invoice(self, amount: int, description: str, expiry_seconds: int) -> Invoice:
        result = self.rpc.call(
            "new_invoice",
            {"amount": hex(amount), "currency": self.currency, "description": description, "expiry": hex(expiry_seconds)},
        )
        return Invoice(
            ref=result["invoice"]["data"]["payment_hash"],
            request=result["invoice_address"],
            amount=amount,
            expires_at=datetime.now(timezone.utc) + timedelta(seconds=expiry_seconds),
        )

    def invoice_state(self, ref: str) -> InvoiceState:
        status = self.rpc.call("get_invoice", {"payment_hash": ref})["status"]

        if status not in INVOICE_STATES:
            raise PaymentRailError(f"Unknown invoice status {status}")

        return INVOICE_STATES[status]

    def send(self, destination: str, amount: int) -> Transfer:
        result = self.rpc.call("send_payment", {"target_pubkey": destination, "amount": hex(amount), "keysend": True})
        return self._transfer(result)

    def transfer_state(self, ref: str) -> Transfer:
        return self._transfer(self.rpc.call("get_payment", {"payment_hash": ref}))

    def client_config(self) -> dict:
        if self._pubkey is None:
            self._pubkey = self.rpc.call("node_info")["pubkey"]

        return {"rail": self.name, "pubkey": self._pubkey, "peer": self.public_peer, "currency": self.currency}

    @staticmethod
    def _transfer(result: dict) -> Transfer:
        return Transfer(
            ref=result["payment_hash"],
            state=PAYMENT_STATES.get(result["status"], TransferState.PENDING),
            fee=int(result.get("fee") or "0x0", 16),
            error=result.get("failed_error"),
        )
