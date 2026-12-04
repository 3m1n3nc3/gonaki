"""Creates the biscuit key pair for Gonaki's Fiber node and signs RPC tokens for the backend.

Usage:
    python biscuit_token.py keypair
    FIBER_BISCUIT_PRIVATE_KEY=ed25519-private/... python biscuit_token.py token [--days N]

The node gets the public key (RPC_BISCUIT_PUBLIC_KEY). The API and worker get the token
(FIBER_RPC_TOKEN).
"""
import argparse
import os
from datetime import datetime, timedelta, timezone

from biscuit_auth import BiscuitBuilder, KeyPair, PrivateKey

BACKEND_PERMISSIONS = """
read("node");
read("peers");
read("channels");
read("invoices");
write("invoices");
read("payments");
write("payments");
"""


def make_keypair() -> None:
    pair = KeyPair()
    print(f"Private key: {pair.private_key}")
    print(f"Public key:  {pair.public_key}")


def make_token(private_key: str, days: int) -> None:
    key = PrivateKey(private_key)
    expires = datetime.now(timezone.utc) + timedelta(days=days)
    builder = BiscuitBuilder(BACKEND_PERMISSIONS)
    builder.add_code("check if time($time), $time <= {expires};", {"expires": expires})
    print(builder.build(key).to_base64())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("keypair")
    token = sub.add_parser("token")
    token.add_argument("--days", type=int, default=90)
    args = parser.parse_args()

    if args.command == "keypair":
        make_keypair()
    else:
        make_token(os.environ["FIBER_BISCUIT_PRIVATE_KEY"], args.days)


if __name__ == "__main__":
    main()
