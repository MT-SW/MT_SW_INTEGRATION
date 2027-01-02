// SPDX-FileCopyrightText: 2026 MT_SW
// SPDX-License-Identifier: MIT
// node --test tests/frontend/

import assert from "node:assert/strict";
import test from "node:test";

import { addedBoards, boardsFromFiles, pickVersion } from "../../custom_components/meshtastic/ha_frontend/release-boards.js";

const known = {
  paper: ["Heltec Paper", "paper", "esp32-s3"],
  "nano-g1": ["Nano G1", "nano-g1", "esp32"],
};

test("domyślnie najnowsza, czyli pierwsza z listy; wybrana zostaje", () => {
  const list = [{ name: "v3(2.8.3)" }, { name: "v2(2.8.3)" }];
  assert.equal(pickVersion(list, ""), "v3(2.8.3)");
  assert.equal(pickVersion(list, "v2(2.8.3)"), "v2(2.8.3)");
  assert.equal(pickVersion(list, "v1"), "v3(2.8.3)");
  assert.equal(pickVersion([], ""), "");
});

test("płytki i układ z nazw plików", () => {
  const boards = boardsFromFiles([
    "MT_SW_firmware-2.8.3.abc-all.zip",
    "MT_SW_firmware-paper-2.8.3.abc.bin",
    "MT_SW_firmware-paper-2.8.3.abc.factory.bin",
    "MT_SW_firmware-new_nrf-2.8.3.abc-ota.zip",
    "MT_SW_firmware-new_nrf-2.8.3.abc.uf2",
    "MT_SW_firmware-pico-2.8.3.abc.uf2",
  ]);
  assert.deepEqual(Object.fromEntries(boards), { paper: "esp32", new_nrf: "nrf52840", pico: "rp2040" });
});

test("nazwa i obrazek nowej płytki", () => {
  const boards = new Map([["paper", "esp32"], ["nanog1", "esp32"], ["paper-inkhud", "esp32"], ["other", "esp32"]]);
  const added = addedBoards(boards, known, { connected: "esp32-s3" });
  assert.deepEqual(added, {
    nanog1: known["nano-g1"],
    "paper-inkhud": ["Heltec Paper (InkHUD)", "paper", "esp32-s3"],
    other: ["other", "", "esp32-s3"],
  });
  assert.equal(addedBoards(new Map([["other", "nrf52840"]]), known, { connected: "esp32-s3" }).other[2], "nrf52840");
});
