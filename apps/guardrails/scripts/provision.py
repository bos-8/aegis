"""Explicit public-model provisioning. Inference never calls this module."""

import argparse
import hashlib
import json
import os
import time
import urllib.request
from pathlib import Path


def digest(path: Path, git_blob: bool = False) -> str:
    result = hashlib.sha1() if git_blob else hashlib.sha256()
    if git_blob:
        result.update(f"blob {path.stat().st_size}\0".encode())
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def provision(root: Path, manifest: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    root = root.resolve()
    records = []
    for model in json.loads(manifest.read_text())["models"]:
        for item in model["files"]:
            target = root / model["id"] / item["path"]
            if not target.resolve().is_relative_to(root):
                raise ValueError("Invalid model path")
            target.parent.mkdir(parents=True, exist_ok=True)
            expected = item.get("sha256") or item["git_blob"]

            def valid(target=target, item=item, expected=expected) -> bool:
                return (
                    target.is_file()
                    and target.stat().st_size == item["size"]
                    and digest(target, not bool(item.get("sha256"))) == expected
                )

            if not valid():
                url = (
                    f"https://huggingface.co/{model['repository']}/resolve/"
                    f"{model['revision']}/{item['path']}?download=true"
                )
                temporary = target.with_name(target.name + ".part")
                print(f"Downloading {model['id']}/{item['path']}", flush=True)
                for attempt in range(3):
                    try:
                        with urllib.request.urlopen(url, timeout=90) as response:
                            with temporary.open("wb") as output:
                                while chunk := response.read(1024 * 1024):
                                    output.write(chunk)
                        if temporary.stat().st_size != item["size"]:
                            raise ValueError("Model size mismatch")
                        if digest(temporary, not bool(item.get("sha256"))) != expected:
                            raise ValueError("Model checksum mismatch")
                        os.replace(temporary, target)
                        break
                    except (OSError, ValueError):
                        if attempt == 2:
                            raise RuntimeError(f"Provisioning failed: {model['id']}") from None
                        time.sleep(2)
            if not valid():
                raise ValueError("Model checksum mismatch")
            records.append(
                {
                    "path": str(target.relative_to(root)).replace("\\", "/"),
                    "sha256": digest(target),
                    "size": target.stat().st_size,
                }
            )
    (root / "verified.json").write_text(json.dumps({"files": records}, indent=2) + "\n")
    print(f"Verified {len(records)} pinned artifacts; inference can now run offline.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument(
        "--manifest", type=Path, default=Path(__file__).parents[1] / "models.lock.json"
    )
    args = parser.parse_args()
    provision(args.directory, args.manifest)
