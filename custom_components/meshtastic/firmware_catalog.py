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


_OURS_PACKAGE = re.compile(r"^MT_SW_firmware-(\d+\.\d+\.\d+)\.[0-9a-f]+-all\.zip$")
_OURS_UF2 = re.compile(r"^MT_SW_firmware-.+-(\d+\.\d+\.\d+)\.[0-9a-f]+\.uf2$")


def our_label(tag: str, names: list[str]) -> str:
    """Np. „MT_SW_FIRMWARE V3 (2.8.3)”: V z tagu, numer bazy z nazw plików."""
    edition = tag.split("(")[0].strip()
    edition = edition[:1].upper() + edition[1:]
    found = next((m for n in names if (m := _OURS_PACKAGE.match(n) or _OURS_UF2.match(n))), None)
    base = f" ({found.group(1)})" if found else ""
    return f"MT_SW_FIRMWARE {edition}{base}"


ORIGINAL_NOTES = "https://api.meshtastic.org/github/firmware/list"


async def releases(hass: Any, source: str) -> list[dict[str, Any]]:
    """Wersje z oznaczeniem alfa i opisem wydania."""
    if source == "ours":
        # kolejność z GitHuba (bez sortowania po numerze: V3 może stać na tej samej bazie co V2)
        return [
            {
                "name": r["tag_name"],
                "label": our_label(r["tag_name"], [a["name"] for a in r["assets"]]),
                "alpha": False,
                "notes": r.get("body") or "",
                "files": [a["name"] for a in r["assets"]],
            }
            for r in await _json(hass, OURS)
            if not r.get("draft") and any(_usable(a["name"]) for a in r["assets"])
        ]
    # Kanały i ich zawartość jak w aplikacji (lista wydań z serwera), z tego tylko wersje mające pliki do pobrania.
    data = (await _json(hass, ORIGINAL_NOTES)).get("releases", {})
    available = set(await versions(hass, source))
    out = []
    for kind in ("stable", "alpha"):
        for release in data.get(kind, []):
            name = "firmware-" + str(release.get("id", "")).removeprefix("v")
            if name in available:
                out.append({"name": name, "alpha": kind == "alpha", "notes": release.get("release_notes") or ""})
    return sorted(out, key=lambda item: _version_key(item["name"]), reverse=True)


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
