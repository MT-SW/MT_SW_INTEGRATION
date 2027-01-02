/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { syncPrefs } from "../../custom_components/meshtastic/ha_frontend/shared-prefs.js";

const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)) };
globalThis.window = { dispatchEvent: () => true };

const fakeHass = (prefs, sent) => ({
  callWS: async (msg) => {
    if (msg.type === "meshtastic/panel_prefs") return { prefs };
    sent.push([msg.key, msg.value]);
    return {};
  },
});

test("pierwsze połączenie dokłada lokalne wpisy, a wspólne wygrywają", async () => {
  memory.set("mtsw-display-prefs", JSON.stringify({ 1: { current: true }, 2: { battery: true } }));
  memory.set("mtsw-quick-chat", "1");
  const sent = [];
  await syncPrefs(fakeHass({ "mtsw-display-prefs": { 1: { current: false } } }, sent));
  assert.deepEqual(JSON.parse(memory.get("mtsw-display-prefs")), { 1: { current: false }, 2: { battery: true } });
  assert.deepEqual(sent, [["mtsw-display-prefs", { 2: { battery: true } }], ["mtsw-quick-chat", 1]]);
  assert.equal(memory.get("mtsw-quick-chat"), "1");
});

test("później lista z Home Assistanta zastępuje lokalną, więc usunięte nie wracają", async () => {
  memory.set("mtsw.antennas", JSON.stringify([{ name: "a" }, { name: "b" }]));
  const sent = [];
  await syncPrefs(fakeHass({ "mtsw.antennas": [{ name: "a" }] }, sent));
  assert.deepEqual(JSON.parse(memory.get("mtsw.antennas")), [{ name: "a" }]);
  assert.ok(!sent.some(([key]) => key === "mtsw.antennas"));
});
