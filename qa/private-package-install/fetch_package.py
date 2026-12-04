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
        raise CheckFailed(f"{label}: GitHub access failed ({code}).")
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
    release = api(f"/releases/{int(receipt['release'])}", "Draft release")
    if not (release["draft"] and release["prerelease"] and release["target_commitish"] == receipt["source"]):
        raise CheckFailed("The release no longer matches the private preview receipt.")
    assets = {asset["id"]: asset for asset in release["assets"]}
    for spec in receipt["assets"].values():
        asset = assets.get(spec["id"])
        if not (asset and asset["state"] == "uploaded" and asset["size"] == spec["size"]
                and re.fullmatch(r"[a-f0-9]{64}", spec["sha256"])
                and asset["digest"] == "sha256:" + spec["sha256"]):
            raise CheckFailed("The release package metadata differs from the receipt.")
    return receipt


def main(kind):
    receipt = verified_receipt()
    if kind == "manifest":
        print("The private release receipt matches all three published asset digests.")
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
