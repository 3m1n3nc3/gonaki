"""Drives the Gonaki API the way the app does, paying from a local fnn node that stands in for the in-app wallet.

The customer node needs an open channel with Gonaki's node. Usage:
    python fiber_e2e.py --api http://127.0.0.1:8000 --customer-rpc http://127.0.0.1:8237 --phone 08030000001
"""
import argparse
import time

import httpx


class CustomerNode:
    def __init__(self, url: str):
        self.client = httpx.Client(base_url=url, timeout=60, trust_env=False)

    def call(self, method: str, params: dict | None = None):
        reply = self.client.post("", json={"id": 1, "jsonrpc": "2.0", "method": method,
                                           "params": [params] if params is not None else []}).json()
        if "error" in reply:
            raise RuntimeError(f"{method}: {reply['error']}")
        return reply["result"]

    def pay(self, invoice: str) -> tuple[str, int]:
        started = time.perf_counter()
        payment = self.call("send_payment", {"invoice": invoice})
        while payment["status"] not in ("Success", "Failed"):
            time.sleep(0.02)
            payment = self.call("get_payment", {"payment_hash": payment["payment_hash"]})

        return payment["status"], round((time.perf_counter() - started) * 1000)


class GonakiApp:
    def __init__(self, url: str):
        self.client = httpx.Client(base_url=url, timeout=120, trust_env=False)

    def sign_in(self, phone: str) -> dict:
        code = self.client.post("/auth/code", json={"phone": phone}).json()["demo_code"]
        session = self.client.post("/auth/verify", json={"phone": phone, "code": code, "lang": "en"}).json()
        self.client.headers["authorization"] = f"Bearer {session['token']}"
        return session["user"]

    def request(self, method: str, path: str, **kwargs):
        response = self.client.request(method, path, **kwargs)
        response.raise_for_status()
        return response.json() if response.content else None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--customer-rpc", default="http://127.0.0.1:8237")
    parser.add_argument("--phone", default="08030000001")
    parser.add_argument("--lon", type=float, default=8.430)
    parser.add_argument("--lat", type=float, default=11.770)
    args = parser.parse_args()

    app, node = GonakiApp(args.api), CustomerNode(args.customer_rpc)
    user = app.sign_in(args.phone)
    app.request("PATCH", "/me", json={"fiber_pubkey": node.call("node_info")["pubkey"]})
    print("signed in as", user["phone"])

    field = app.request("POST", "/fields", json={"name": "Kura rice", "crop": "rice", "season": "rainy",
                                                 "pin": {"lon": args.lon, "lat": args.lat, "hectares": 5}})
    quote = app.request("GET", f"/fields/{field['id']}/quote")
    print(f"field {field['id']}: {field['hectares']} ha, quote ₦{quote['price_ngn']} ({quote['price_ckb']} CKB), "
          f"image {quote['scene_date']}")

    scan = app.request("POST", f"/fields/{field['id']}/scans")
    status, ms = node.pay(scan["payment"]["request"])
    payment = app.request("POST", f"/payments/{scan['payment']['id']}/confirm", json={"settle_ms": ms})
    print(f"paid scan over Fiber: {status} in {ms} ms, Gonaki sees {payment['status']}")

    started = time.monotonic()
    for _ in range(90):
        scan = app.request("GET", f"/scans/{scan['id']}")
        report_settled = scan["report"] is not None or time.monotonic() - started > 60
        if scan["status"] in ("failed", "no_clear_image") or (scan["status"] == "done" and report_settled):
            break
        time.sleep(2)
    print("scan", scan["status"], scan["summary"] and scan["summary"]["overall"], "report", scan["report"] and scan["report"]["status"])

    budget = app.request("POST", f"/fields/{field['id']}/budget", json={"cap_ngn": 900, "auto_scan_days": 5})
    status, ms = node.pay(budget["funding_payment"]["request"])
    app.request("POST", f"/payments/{budget['funding_payment']['id']}/confirm", json={"settle_ms": ms})
    print(f"funded season budget ₦900: {status} in {ms} ms")

    refund = app.request("DELETE", f"/fields/{field['id']}/budget")
    print("stopped auto-scans, refund over Fiber:", refund and refund["status"], refund and refund["amount_ngn"])


if __name__ == "__main__":
    main()
