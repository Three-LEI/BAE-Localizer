"""Build the BAE plugin localizer CEP release directory and ZIP atomically.

The version comes from prototype/cep-panel/CSXS/manifest.xml. The previous
release of the same version under dist/ is replaced only after the new payload
and ZIP archive have been assembled and checked.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "prototype" / "cep-panel"
DIST = ROOT / "dist"
MANIFEST = SOURCE / "CSXS" / "manifest.xml"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy_release_payload(payload: Path) -> Path:
    bundle = payload / "local.bae.localizer"
    shutil.copytree(
        SOURCE,
        bundle,
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "Thumbs.db"),
    )
    extras = {
        "MinHook-AUTHORS.txt": ROOT / "prototype" / "label-hook" / "vendor" / "minhook" / "AUTHORS.txt",
        "MinHook-LICENSE.txt": ROOT / "prototype" / "label-hook" / "vendor" / "minhook" / "LICENSE.txt",
        "user.example.json": ROOT / "prototype" / "examples" / "user.example.json",
        "使用说明.txt": ROOT / "prototype" / "packaging" / "使用说明.txt",
        "LICENSE.txt": ROOT / "LICENSE",
        "THIRD_PARTY_NOTICES.md": ROOT / "THIRD_PARTY_NOTICES.md",
    }
    required = [
        "CSXS/manifest.xml",
        "index.html",
        "editor.html",
        "editor.js",
        "editor.css",
        "network.js",
        "update.ps1",
        "dictionary/builtin.json",
        "dictionary/builtin-editor.json",
        "dictionary/builtin-controls.json",
        "bin/bae_label_hook.dll",
        "bin/bae-localizer-bridge.exe",
    ]
    for relative in required:
        if not (bundle / relative).is_file():
            raise FileNotFoundError(f"release payload is missing {relative}")
    for name, source in extras.items():
        shutil.copyfile(source, payload / name)
    return bundle


def write_zip(payload: Path, archive: Path) -> None:
    files = sorted(path for path in payload.rglob("*") if path.is_file())
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for path in files:
            zf.write(path, path.relative_to(payload).as_posix())
    with zipfile.ZipFile(archive) as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"ZIP CRC check failed for {bad}")
        if len(zf.infolist()) != len(files):
            raise RuntimeError("ZIP entry count does not match the release payload")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", help="expected manifest version; used to reject a stale payload")
    args = parser.parse_args()

    manifest = MANIFEST.read_text(encoding="utf-8")
    match = re.search(r'ExtensionBundleVersion="([^"]+)"', manifest)
    if match is None:
        raise ValueError("ExtensionBundleVersion not found in manifest.xml")
    version = match.group(1)
    if not re.fullmatch(r"[0-9A-Za-z._-]+", version):
        raise ValueError(f"unsupported version string: {version!r}")
    if args.version and args.version != version:
        raise ValueError(f"manifest version {version} does not match requested {args.version}")

    target = DIST / f"BAE-Localizer-{version}"
    archive = DIST / f"BAE-Localizer-{version}.zip"
    if target.parent.resolve() != DIST.resolve() or archive.parent.resolve() != DIST.resolve():
        raise ValueError("release output escaped the dist directory")

    with tempfile.TemporaryDirectory(prefix=f".{target.name}-", dir=DIST) as temporary:
        temp = Path(temporary)
        payload = temp / "payload"
        payload.mkdir()
        copy_release_payload(payload)
        temp_archive = temp / archive.name
        write_zip(payload, temp_archive)

        if target.exists():
            if not target.is_dir() or target.is_symlink():
                raise RuntimeError(f"unexpected non-directory release target: {target}")
            shutil.rmtree(target)
        if archive.exists():
            archive.unlink()
        shutil.move(str(payload), str(target))
        shutil.move(str(temp_archive), str(archive))

    bundle_files = sorted(path for path in (target / "local.bae.localizer").rglob("*") if path.is_file())
    all_files = sorted(path for path in target.rglob("*") if path.is_file())
    with zipfile.ZipFile(archive) as zf:
        if zf.testzip() is not None:
            raise RuntimeError("installed ZIP failed its CRC check")
        entry_count = len(zf.infolist())
    if len(bundle_files) != 21 or len(all_files) != 27 or entry_count != len(all_files):
        raise RuntimeError(
            f"unexpected release counts: extension={len(bundle_files)}, release={len(all_files)}, zip={entry_count}"
        )

    print(f"version={version}")
    print(f"release={target}")
    print(f"extension_files={len(bundle_files)} release_files={len(all_files)} zip_entries={entry_count}")
    print(f"zip_bytes={archive.stat().st_size} zip_sha256={sha256(archive)}")
    print("hook_sha256=" + sha256(target / "local.bae.localizer" / "bin" / "bae_label_hook.dll"))
    print("bridge_sha256=" + sha256(target / "local.bae.localizer" / "bin" / "bae-localizer-bridge.exe"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
