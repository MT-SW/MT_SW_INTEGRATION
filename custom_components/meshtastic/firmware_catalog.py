# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT

"""Lista wydań firmware (nasze MT_SW_FIRMWARE i oryginalne) oraz pobieranie z kontrolą sumy.

Adresy są stałe: panel podaje tylko źródło, wersję i nazwę pliku, a adres i sumę bierzemy z GitHuba.
Pliki nasze mają sumę SHA-256 w wydaniu, oryginalne (meshtastic.github.io) — sumę obiektu git.
"""

from __future__ import annotations

import hashlib
import re
from typing import Any

import aiohttp
from homeassistant.helpers.aiohttp_client import async_get_clientsession

OURS = "https://api.github.com/repos/MT-SW/MT_SW_FIRMWARE/releases?per_page=10"
ORIGINAL = "https://api.github.com/repos/meshtastic/meshtastic.github.io/contents/"
MAX_BYTES = 8 * 1024 * 1024
_VERSION = re.compile(r"^firmware-\d+\.\d+\.\d+\.[0-9a-f]+$")


def _usable(name: str) -> bool:
    """Tylko pliki do aktualizacji bez kabla: aplikacja ESP32 (.bin) i paczka DFU nRF52 (-ota.zip)."""
    lower = name.lower()
    if lower.endswith("-ota.zip"):
        return True
    return lower.endswith(".bin") and "firmware-" in lower and not lower.endswith(".factory.bin")


async def _json(hass: Any, url: str) -> Any:
    async with async_get_clientsession(hass).get(url, timeout=aiohttp.ClientTimeout(total=30)) as response:
        response.raise_for_status()
        return await response.json()


def _version_key(name: str) -> list[int]:
    return [int(part) for part in name.removeprefix("firmware-").split(".")[:3]]


async def versions(hass: Any, source: str) -> list[str]:
    if source == "ours":
        return [r["tag_name"] for r in await _json(hass, OURS) if any(_usable(a["name"]) for a in r["assets"])]
    names = [x["name"] for x in await _json(hass, ORIGINAL) if _VERSION.match(x["name"])]
    return sorted(names, key=_version_key, reverse=True)


ORIGINAL_NOTES = "https://api.meshtastic.org/github/firmware/list"


async def releases(hass: Any, source: str) -> list[dict[str, Any]]:
    """Wersje z oznaczeniem alfa i opisem wydania."""
    if source == "ours":
        return [
            {"name": r["tag_name"], "alpha": bool(r.get("prerelease")), "notes": r.get("body") or ""}
            for r in await _json(hass, OURS)
            if any(_usable(a["name"]) for a in r["assets"])
        ]
    info: dict[str, tuple[bool, str]] = {}
    try:
        data = (await _json(hass, ORIGINAL_NOTES)).get("releases", {})
        for kind in ("alpha", "stable"):
            for release in data.get(kind, []):
                info[str(release.get("id", "")).removeprefix("v")] = (kind == "alpha", release.get("release_notes") or "")
    except (aiohttp.ClientError, TimeoutError, ValueError, AttributeError):
        pass  # bez opisów lista nadal działa, wszystko jako stabilne
    out = []
    for name in await versions(hass, source):
        alpha, notes = info.get(name.removeprefix("firmware-"), (False, ""))
        out.append({"name": name, "alpha": alpha, "notes": notes})
    return out


async def files(hass: Any, source: str, version: str) -> list[dict[str, Any]]:
    if source == "ours":
        release = next((r for r in await _json(hass, OURS) if r["tag_name"] == version), None)
        found = [
            {"name": a["name"], "size": a["size"], "url": a["browser_download_url"], "digest": a.get("digest") or ""}
            for a in (release or {}).get("assets", [])
        ]
    else:
        if not _VERSION.match(version):
            return []
        found = [
            {"name": x["name"], "size": x["size"], "url": x.get("download_url") or "", "digest": f"git:{x['sha']}"}
            for x in await _json(hass, ORIGINAL + version)
        ]
    return [f for f in found if _usable(f["name"]) and f["size"] <= MAX_BYTES]


def checksum_ok(data: bytes, digest: str) -> bool:
    """Brak sumy albo nieznany rodzaj = odrzucamy."""
    kind, _, value = digest.partition(":")
    if kind == "sha256":
        return hashlib.sha256(data).hexdigest() == value
    if kind == "git":
        return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest() == value  # noqa: S324
    return False


async def download(hass: Any, source: str, version: str, name: str) -> bytes:
    item = next((f for f in await files(hass, source, version) if f["name"] == name), None)
    if item is None:
        msg = "Nie ma takiego pliku w wydaniu."
        raise ValueError(msg)
    async with async_get_clientsession(hass).get(item["url"], timeout=aiohttp.ClientTimeout(total=120)) as response:
        response.raise_for_status()
        data = await response.content.read(-1)
    if not checksum_ok(data, item["digest"]):
        msg = "Suma kontrolna się nie zgadza — plik odrzucony."
        raise ValueError(msg)
    return data
