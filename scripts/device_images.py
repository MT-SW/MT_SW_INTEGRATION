#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT
"""
Obrazki urządzeń i lista płytek w panelu, przepisane z aplikacji (aplikację tylko czytamy):

    python3 scripts/device_images.py <folder MT_SW_APP>
    python3 scripts/web_device_images.py

Kopiuje rysunki do ha_frontend/devices i odtwarza tabele w ha_frontend/device-images.js według zasad aplikacji
(DeviceHardwareImage.kt, ExtraDeviceHardware.kt, device_hardware.json).
"""

import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "custom_components" / "meshtastic"
PANEL = ROOT / "ha_frontend"


def block(source: str, name: str) -> str:
    return re.search(rf"{name}\s*=\s*(?:mapOf|setOf)\((.*?)\)$", source, re.MULTILINE | re.DOTALL)[1]


def main() -> None:
    app = Path(sys.argv[1])
    drawings = app / "core/resources/composeResources/files/devices"
    for svg in drawings.glob("*.svg"):
        shutil.copyfile(svg, PANEL / "devices" / svg.name)
    names = {svg.stem for svg in drawings.glob("*.svg")}

    proto = (ROOT / "aiomeshtastic/protobuf/mesh_pb2.pyi").read_text(encoding="utf-8")
    enum = proto.split("class _HardwareModel:", 1)[1].split("class HardwareModel(", 1)[0]
    models = {name: int(value) for name, value in re.findall(r"^    (\w+): _HardwareModel\.ValueType  # (\d+)", enum, re.MULTILINE)}

    picture = (app / "core/ui/src/org/meshtastic/core/ui/component/DeviceHardwareImage.kt").read_text(encoding="utf-8")
    by_model_own = {
        models[m]: n for m, n in re.findall(r'HardwareModel\.(\w+)\.value to "([^"]+)"', block(picture, "OWN_DRAWING_BY_MODEL"))
    }
    own_targets = set(re.findall(r'"([^"]+)"', block(picture, "OWN_DRAWING_TARGETS")))
    of_target = dict(re.findall(r'"([^"]+)" to "([^"]+)"', block(picture, "DRAWING_OF_TARGET")))

    listed = json.loads((app / "androidApp/src/main/assets/device_hardware.json").read_text(encoding="utf-8"))
    extras_kt = (app / "core/data/src/org/meshtastic/core/data/repository/ExtraDeviceHardware.kt").read_text(encoding="utf-8")
    targets = {e["platformioTarget"].lower() for e in listed}
    listed_models = {e["hwModel"] for e in listed}
    extras = []
    for m, target, arch, title, own in re.findall(
        r'extra\(\s*HardwareModel\.(\w+),\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)"(?:,\s*"([^"]+)")?,?\s*\)', extras_kt
    ):
        if target.lower() not in targets:
            extras.append(
                {
                    "hwModel": models[m],
                    "platformioTarget": target,
                    "architecture": arch,
                    "displayName": title,
                    "images": [f"{own or target.replace('_', '-')}.svg"],
                }
            )

    def drawing(entry: dict) -> str:
        target = entry["platformioTarget"]
        images = entry.get("images") or []
        hero = (images[1] if len(images) > 1 else images[0] if images else "").removesuffix(".svg")
        candidates = [by_model_own.get(entry["hwModel"]), target if target in own_targets else None, hero, target, of_target.get(target)]
        name = next((c for c in candidates if c in names), "")
        # jak w aplikacji domyślnie: płytka w obudowie, jeśli mamy taki rysunek
        board = name.removesuffix("-case").removesuffix("_case")
        return next((c for c in (f"{board}-case", f"{board}_case") if c in names), name)

    by_model = {}
    for model, value in sorted(models.items(), key=lambda item: item[1]):
        if model in ("UNSET", "PRIVATE_HW"):
            continue
        entry = next((e for e in listed if e["hwModel"] == value), None)
        if entry is None and value not in listed_models:
            entry = next((e for e in extras if e["hwModel"] == value), None)
        own = drawing(entry) if entry else by_model_own.get(value) or model.lower().replace("_", "-")
        if own in names:
            by_model[model] = own

    by_target = {}
    for entry in listed + extras:
        key = entry["platformioTarget"].lower().replace("_", "-")
        by_target.setdefault(key, [entry["displayName"], drawing(entry), entry["architecture"]])

    quote = lambda value: json.dumps(value, ensure_ascii=False)
    tables = {
        "const DRAWINGS = new Set([": (",\n".join(f"  {quote(n)}" for n in sorted(names)), "]);"),
        "const DRAWING_OF_TARGET = {": (",\n".join(f"  {quote(k)}: {quote(v)}" for k, v in of_target.items()), "};"),
        "const BY_MODEL = {": ("\n".join(f"  {m}: {quote(n)}," for m, n in by_model.items()), "};"),
        "const BY_TARGET = {": (
            "\n".join(f"  {quote(k)}: [{', '.join(quote(x) for x in v)}]," for k, v in by_target.items()),
            "};",
        ),
    }
    path = PANEL / "device-images.js"
    source = path.read_text(encoding="utf-8")
    for start, (body, end) in tables.items():
        head, rest = source.split(start, 1)
        source = f"{head}{start}\n{body}\n{end}{rest.split(end, 1)[1]}"
    path.write_text(source, encoding="utf-8")
    print(f"Panel: {len(names)} rysunków, {len(by_model)} modeli, {len(by_target)} płytek")


if __name__ == "__main__":
    main()
