#!/usr/bin/env python3
"""Build SuperBox Companion AstroBox V4 plugin into dist/plugin.wasm and .abp package."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"


def resolve_componentize_py(explicit: str | None) -> list[str]:
    if explicit:
        return [explicit]
    # Check sibling script in active virtualenv first
    exe_name = "componentize-py.exe" if os.name == "nt" else "componentize-py"
    sibling = Path(sys.executable).resolve().parent / exe_name
    if sibling.is_file():
        return [str(sibling)]
    found = shutil.which("componentize-py")
    if found:
        return [found]
    return [sys.executable, "-m", "componentize_py"]


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SuperBox Companion AstroBox V4 plugin")
    parser.add_argument("--package", action="store_true", help="Create installable .abp package")
    parser.add_argument(
        "--componentize-py",
        default=None,
        help="Optional explicit path to componentize-py CLI executable",
    )
    parser.add_argument(
        "--world",
        default="superbox-v4",
        help="WIT world name to compile (default: superbox-v4)",
    )
    args = parser.parse_args()

    manifest_path = ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    entry = manifest["entry"]

    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)

    cli = resolve_componentize_py(args.componentize_py)
    cmd = [
        *cli,
        "-d",
        str(ROOT / "wit"),
        "-w",
        args.world,
        "componentize",
        "app",
        "-p",
        str(ROOT / "src"),
        "-o",
        str(DIST / entry),
    ]
    print("Running:", " ".join(cmd))
    result = subprocess.run(cmd, cwd=ROOT)
    if result.returncode != 0:
        return result.returncode

    shutil.copy2(manifest_path, DIST / "manifest.json")
    icon_rel = manifest.get("icon", "")
    icon = ROOT / icon_rel if icon_rel else None
    if icon and icon.is_file():
        shutil.copy2(icon, DIST / icon.name)

    wasm_size_mb = (DIST / entry).stat().st_size / (1024 * 1024)
    print(f"Built WASM component -> {DIST / entry} ({wasm_size_mb:.2f} MB)")

    if args.package:
        abp_name = f"{manifest['name'].replace(' ', '-')}-{manifest['version']}.abp"
        abp_path = ROOT / abp_name
        with zipfile.ZipFile(abp_path, "w", zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(DIST.rglob("*")):
                if path.is_file():
                    archive.write(path, path.relative_to(DIST).as_posix())
        abp_size_mb = abp_path.stat().st_size / (1024 * 1024)
        print(f"Packaged ABP -> {abp_path} ({abp_size_mb:.2f} MB)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
