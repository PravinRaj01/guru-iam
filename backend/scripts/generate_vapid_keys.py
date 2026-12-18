"""Make a VAPID key pair for web push and add it to an env file.

    python scripts/generate_vapid_keys.py --env .env --subject https://<the site>

Writes VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, base64url as the
web-push npm package writes them. Refuses to replace a pair that is already
there: a new pair stops every existing subscription. The private key is never
printed.
"""

import argparse
import base64
import sys
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

NAMES = ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT")


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def new_pair() -> tuple[str, str]:
    key = ec.generate_private_key(ec.SECP256R1())
    public = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    private = key.private_numbers().private_value.to_bytes(32, "big")
    return b64url(public), b64url(private)


def has_value(lines: list[str], name: str) -> bool:
    return any(line.startswith(f"{name}=") and line.split("=", 1)[1].strip() for line in lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--env", required=True, help="the env file to add the keys to")
    parser.add_argument("--subject", required=True, help="https:// address of the site")
    args = parser.parse_args()
    if not args.subject.startswith(("https://", "mailto:")):
        parser.error("--subject must start with https:// or mailto:")

    path = Path(args.env)
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    if has_value(lines, "VAPID_PRIVATE_KEY"):
        print(f"{path} already has a VAPID key pair; not replacing it.", file=sys.stderr)
        return 1

    public, private = new_pair()
    values = dict(zip(NAMES, (public, private, args.subject), strict=True))
    kept = [line for line in lines if line.split("=", 1)[0] not in values]
    kept += [f"{name}={value}" for name, value in values.items()]
    path.write_text("\n".join(kept) + "\n", encoding="utf-8")
    print(f"Added {', '.join(NAMES)} to {path}. Public key: {public}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
