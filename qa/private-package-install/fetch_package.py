"""Verify a private release receipt and download one approved package to runner temp."""

import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


REPOSITORY = "heat936/Athlys2"
RECEIPT_COMMIT = "44e411b21ae25cc66f6fe4bd4133a98b3506ad3f"
PACKAGES = {"android", "windows", "club"}


class CheckFailed(Exception):
    pass


def api(endpoint, label, destination=None):
    accept = "application/octet-stream" if destination else "application/vnd.github+json"
    result = subprocess.run(
        ["gh", "api", "-H", f"Accept: {accept}", f"repos/{REPOSITORY}{endpoint}"],
        stdout=destination or subprocess.PIPE, stderr=subprocess.PIPE, timeout=300,
    )
    if result.returncode:
        status = re.search(rb"HTTP (\d{3})", result.stderr)
        code = status[1].decode() if status else "unavailable"
        known_reasons = {
            b"rate limit": "rate limit",
            b"resource not accessible": "credential permissions",
            b"access to this repository has been blocked": "repository access policy",
            b"organization has enabled or enforced saml": "organization SSO",
            b"must have push access": "draft visibility",
        }
        reason = next((name for marker, name in known_reasons.items() if marker in result.stderr.lower()), "unspecified")
        raise CheckFailed(f"{label}: GitHub access failed ({code}, {reason}).")
    if destination is None:
        return json.loads(result.stdout)


def verified_receipt():
    if not os.environ.get("GH_TOKEN"):
        raise CheckFailed("The QA repository's private-release read credential is missing.")
    if api("", "Private repository").get("private") is not True:
        raise CheckFailed("Private repository visibility check failed.")
    contents = api(f"/contents/qa/native-install-receipt.json?ref={RECEIPT_COMMIT}", "Receipt")
    receipt = json.loads(base64.b64decode(contents["content"]))
    if receipt["schema"] != 1 or set(receipt["assets"]) != PACKAGES:
        raise CheckFailed("Unexpected receipt format.")
    if not (isinstance(receipt["release"], int) and re.fullmatch(r"[a-f0-9]{40}", receipt["source"])):
        raise CheckFailed("Invalid private release reference.")
    for spec in receipt["assets"].values():
        if not (isinstance(spec["id"], int) and spec["id"] > 0 and spec["size"] > 0
                and re.fullmatch(r"[a-f0-9]{64}", spec["sha256"])):
            raise CheckFailed("Invalid package identity in the immutable receipt.")
    return receipt


def main(kind):
    receipt = verified_receipt()
    if kind == "manifest":
        print("The pinned receipt identifies all three private packages and their SHA-256 digests.")
        return
    spec = receipt["assets"][kind]
    root = Path(os.environ["RUNNER_TEMP"]) / "athlys-install-check"
    root.mkdir(exist_ok=True)
    binary = root / ("package.apk" if kind == "android" else "setup.exe")
    with binary.open("wb") as target:
        api(f"/releases/assets/{int(spec['id'])}", "Package download", target)
    digest = hashlib.sha256()
    with binary.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    if binary.stat().st_size != spec["size"] or digest.hexdigest() != spec["sha256"]:
        binary.unlink()
        raise CheckFailed("Downloaded package failed exact size or SHA-256 verification.")
    if kind != "android":
        if not re.fullmatch(r"[\w -]+\.exe", spec["executable"]) or not 1 <= int(spec["port"]) <= 65535:
            raise CheckFailed("Invalid desktop launch metadata.")
        (root / "local.json").write_text(json.dumps({k: spec[k] for k in ("executable", "port")}), encoding="utf-8")
    print("Private package verified by size and SHA-256.")


if __name__ == "__main__":
    try:
        kind = sys.argv[1]
        if kind not in PACKAGES | {"manifest"}:
            raise CheckFailed("Unknown check.")
        main(kind)
    except CheckFailed as error:
        sys.exit(str(error))
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError):
        sys.exit("Private release verification could not complete.")
