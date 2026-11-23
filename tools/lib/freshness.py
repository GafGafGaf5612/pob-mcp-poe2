"""Freshness gate for tools/data in Python tools (the same contract as lib/freshness.mjs).

    from freshness import verify
    verify("gemlevels.json")     # stale -> SystemExit with the refresh command

Environment: POB_DATA_ALLOW_STALE=1 / POB_DATA_STRICT=1 / POB_DATA_QUIET=1.
Manifest schema and per-file rules: tools/data/README.md.
"""
import hashlib
import json
import os
import sys
import time
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
ROOT = TOOLS.parent
DATA = TOOLS / "data"
MANIFEST = DATA / "manifest.json"
ALLOW = os.environ.get("POB_DATA_ALLOW_STALE") == "1"
STRICT = os.environ.get("POB_DATA_STRICT") == "1"
QUIET = os.environ.get("POB_DATA_QUIET") == "1"


def _pob_src() -> Path:
    try:
        cfg = json.loads((ROOT / ".mcp.json").read_text(encoding="utf-8"))
        env = (cfg.get("mcpServers", {}).get("pob", {}) or {}).get("env", {}) or {}
    except Exception:
        env = {}
    fallback = Path.home() / "Library/Application Support/PathOfBuildingMac/src"
    return Path(os.environ.get("POB_PATH") or os.environ.get("POB_SRC") or env.get("POB_PATH") or fallback)


POB_SRC = _pob_src()


def _sha(file: Path):
    try:
        return hashlib.sha256(file.read_bytes()).hexdigest()
    except OSError:
        return None


def _manifest():
    if not MANIFEST.exists():
        return None
    try:
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        return {"error": str(exc), "files": {}}


def _tree_version():
    try:
        text = (POB_SRC / "GameVersions.lua").read_text(encoding="utf-8")
        import re
        m = re.search(r"treeVersionList\s*=\s*\{([\s\S]*?)\}", text)
        versions = re.findall(r'"([^"]+)"', m.group(1)) if m else []
        return versions[-1] if versions else None
    except OSError:
        return None


def check(name: str):
    file = DATA / name
    manifest = _manifest()
    if manifest is None:
        return "UNVERIFIED", "warn", "tools/data/manifest.json is missing", "node tools/data/refresh.mjs"
    if manifest.get("error"):
        return "UNVERIFIED", "warn", f"manifest.json is invalid: {manifest['error']}", "fix tools/data/manifest.json"
    rec = manifest.get("files", {}).get(name)
    if not rec:
        return "UNVERIFIED", "warn", "no manifest entry (provenance unknown)", "add it to tools/data/refresh.mjs"
    if rec.get("type") == "self-checked":
        return "SELF", "ok", rec.get("checker", "checked by its own module"), None
    if not file.exists():
        return "MISSING", "fail", f"file not found: {file.relative_to(ROOT)}", rec.get("generator") or "node tools/data/refresh.mjs"
    if rec.get("type") == "external":
        days = (time.time() - file.stat().st_mtime) / 86400
        limit = rec.get("maxAgeDays", 365)
        level = "fail" if rec.get("ageSeverity") == "fail" else "warn"
        if days > limit:
            return "OLD", level, f"{days:.0f} days old (max {limit}); external snapshot", rec.get("note") or "update and re-run refresh --stamp"
        return "OK", "ok", f"external snapshot, {days:.0f} days old", None
    want = rec.get("sha256")
    if want and _sha(file) != want:
        return "EDITED", "fail", "file hash differs from the manifest", rec.get("generator") or "node tools/data/refresh.mjs"
    for rel in rec.get("source", []) or []:
        src = POB_SRC / rel
        if not src.exists():
            return "STALE", "fail", f"source missing: {rel} (POB_PATH={POB_SRC})", rec.get("generator") or "node tools/data/refresh.mjs"
        recorded = (rec.get("sourceSha256") or {}).get(rel)
        if recorded and _sha(src) != recorded:
            return "STALE", "fail", f"source changed: {rel}", rec.get("generator") or "node tools/data/refresh.mjs"
    if rec.get("treeVersion"):
        live = _tree_version()
        if live and live != rec["treeVersion"]:
            return "STALE", "fail", f"generated for tree {rec['treeVersion']}, PoB has {live}", rec.get("generator") or "node tools/data/refresh.mjs"
    return "OK", "ok", f"generated {rec.get('generatedAt', '?')}", None


def verify(name: str):
    status, level, detail, fix = check(name)
    message = f"[data] {name}: {status} — {detail}. Fix: {fix}"
    if level == "fail" and not ALLOW:
        raise SystemExit(message)
    if level == "warn" and STRICT and not ALLOW:
        raise SystemExit(message)
    if level != "ok" and not QUIET:
        sys.stderr.write(f"\n{message}\n")
    return status
