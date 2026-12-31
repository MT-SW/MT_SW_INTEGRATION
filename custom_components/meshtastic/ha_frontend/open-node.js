/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Plakietka węzła jako przycisk: prosi panel o otwarcie szczegółów tego węzła na liście węzłów.
 */

export function openNode(event, nodeId) {
  event.stopPropagation();
  console.info("MT_SW: otwieram szczegóły węzła z plakietki");
  event.currentTarget.dispatchEvent(
    new CustomEvent("mtsw-open-node", { detail: { nodeId }, bubbles: true, composed: true })
  );
}
