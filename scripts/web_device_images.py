#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 MT_SW
#
# SPDX-License-Identifier: MIT
"""
Nasze obrazki urządzeń w zbudowanym kliencie web (meshtastic_web/static).

Uruchom po każdej przebudowie klienta i po zmianie obrazków w panelu:

    python3 scripts/web_device_images.py

Bierze tabelę model -> plik z ha_frontend/device-images.js, podmienia nią tabelę w paczce klienta
i kopiuje potrzebne obrazki z ha_frontend/devices do static/devices (stare usuwa).
"""

import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "custom_components" / "meshtastic"
PANEL = ROOT / "ha_frontend"
STATIC = ROOT / "meshtastic_web" / "static"


def main() -> None:
    source = (PANEL / "device-images.js").read_text(encoding="utf-8")
    block = source.split("const BY_MODEL = {", 1)[1].split("};", 1)[0]
    table = dict(re.findall(r'^\s*(\w+): "([^"]+)",$', block, re.MULTILINE))
    first = "DIY_V1"
    new = ",".join(f"{model}:`{table[model]}.svg`" for model in [first, *(m for m in table if m != first)])
    new = "{" + new + ",UNKNOWN:`unknown.svg`}"

    pattern = re.compile(r"\{DIY_V1:`[^{}]*UNKNOWN:`unknown\.svg`\}")
    bundles = [p for p in STATIC.glob("index-*.js") if pattern.search(p.read_text(encoding="utf-8"))]
    if len(bundles) != 1:
        sys.exit(f"Nie znaleziono tabeli obrazków w paczce klienta (pasujących plików: {len(bundles)})")
    text, count = pattern.subn(lambda _: new, bundles[0].read_text(encoding="utf-8"))
    if count != 1:
        sys.exit(f"Tabela obrazków występuje {count} razy")

    names = sorted({*table.values(), "unknown"})
    target = STATIC / "devices"
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir()
    for name in names:
        shutil.copyfile(PANEL / "devices" / f"{name}.svg", target / f"{name}.svg")
    shutil.copyfile(PANEL / "devices" / "LICENSE-M5Stack.txt", target / "LICENSE-M5Stack.txt")
    licence = (PANEL / "devices" / "LICENSE.md").read_text(encoding="utf-8")
    (target / "LICENSE.md").write_text(licence.replace("../../LICENSES", "../../../LICENSES"), encoding="utf-8")
    bundles[0].write_text(text, encoding="utf-8")
    print(f"Klient web: {len(table)} modeli, {len(names)} obrazków")


if __name__ == "__main__":
    main()
