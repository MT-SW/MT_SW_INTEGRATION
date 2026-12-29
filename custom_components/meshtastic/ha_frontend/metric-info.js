/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 * SPDX-License-Identifier: MIT
 */
/* Okno „Informacja” w metrykach węzła: opisy i przełączniki jak w aplikacji. */
import { html, css } from "./vendor/lit/lit-element.js";
import { nodePrefs, setNodePref } from "./display-prefs.js";
import "./node-watch.js";

const DEFS = {
  chutil: ["Zajęcie kanału", "Wykorzystanie dla bieżącego kanału, w tym prawidłowego TX/RX oraz zniekształconego RX (czyli szumu).", "Channel utilization", "Utilization of the current channel, including valid TX, RX and malformed RX (noise)."],
  airutil: ["Czas nadawania", "Procent czasu wykorzystanego do transmisji w ciągu ostatniej godziny.", "Air utilization", "Percent of airtime used for transmission within the last hour."],
  snr: ["SNR", "Współczynnik sygnału do szumu: poziom pożądanego sygnału w stosunku do szumu tła. Wyższy SNR oznacza czystszy sygnał i pewniejszą transmisję.", "SNR", "Signal-to-noise ratio. A higher SNR means a cleaner signal and a more reliable link."],
  rssi: ["RSSI", "Poziom mocy odbieranej przez antenę. Wyższa wartość zwykle oznacza silniejsze i stabilniejsze połączenie.", "RSSI", "Power level received by the antenna. Higher usually means a stronger, steadier link."],
  noise: ["Szum tła", "Szum tła RF mierzony przez odbiornik radiowy. Niższe wartości zwykle oznaczają cichsze otoczenie odbiornika; -90 dBm to punkt odniesienia dla dużego ruchu, nie twardy próg błędu.", "Noise floor", "RF background noise measured by the receiver. Lower usually means a quieter site."],
  battery: ["Bateria", "Poziom naładowania zgłaszany przez węzeł. Wartość powyżej 100% oznacza zasilanie zewnętrzne.", "Battery", "Charge level reported by the node. Above 100% means external power."],
  voltage: ["Napięcie", "Napięcie zasilania zgłaszane przez węzeł.", "Voltage", "Supply voltage reported by the node."],
  iaq: ["IAQ", "Jakość powietrza w pomieszczeniach: wartość względna w skali IAQ mierzona czujnikiem BME680. Zakres 0–500.", "IAQ", "Indoor air quality, a relative 0–500 value from a BME680 sensor."],
};
const BY_METRIC = { device: ["battery", "voltage", "chutil", "airutil"], signal: ["noise", "snr", "rssi"], environment: ["iaq"], power: ["voltage"] };

export function renderMetricInfo(host, metric, nodeId, close) {
  const pl = ((host.hass && host.hass.language) || "pl").startsWith("pl");
  const toggle = (key, title, hint) => html`<label class="sw"><input type="checkbox" .checked=${Boolean(nodePrefs(nodeId)[key])}
      @change=${(e) => setNodePref(nodeId, key, e.target.checked)} /><span><b>${title}</b><small>${hint}</small></span></label>`;
  return html`<div class="mi-back" @click=${(e) => e.target === e.currentTarget && close()}>
    <div class="mi-box" role="dialog">
      <div class="mi-head"><h3>${pl ? "Informacja" : "Info"}</h3><button class="chip" @click=${close}>${pl ? "Zamknij" : "Close"}</button></div>
      ${(BY_METRIC[metric] || []).map((k) => html`<p><b>${DEFS[k][pl ? 0 : 2]}</b><br />${DEFS[k][pl ? 1 : 3]}</p>`)}
      ${metric === "device"
        ? toggle("battery", pl ? "Odwróć wskazanie zasilania / baterii" : "Swap power / battery indication",
            pl ? "Włącz, jeśli węzeł pokazuje zasilanie, gdy pracuje na baterii, a procent, gdy się ładuje. Procent jest szacowany z napięcia." : "Turn on if the node shows power while on battery and a percentage while charging.")
        : ""}
      ${metric === "environment" || metric === "power"
        ? toggle("current", pl ? "Odwróć znak prądu" : "Invert current sign",
            pl ? "Włącz, jeśli czujnik prądu jest podłączony odwrotnie i ładowanie pokazuje się na minusie." : "Turn on if the current sensor is wired backwards.")
        : ""}
      ${metric === "signal" ? html`<mesh-node-watch .hass=${host.hass} .entryId=${host.entryId} .nodeId=${host.embed?.node.is_gateway ? 0 : nodeId} .lnaOnly=${true}></mesh-node-watch>` : ""}
    </div>
  </div>`;
}

export const metricInfoStyles = css`
  .mi-back { position: fixed; inset: 0; z-index: 2000; background: rgba(0, 0, 0, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .mi-box { width: min(480px, 100%); max-height: 100%; overflow-y: auto; box-sizing: border-box; padding: 16px 20px; border-radius: 24px; background: var(--card-background-color); color: var(--primary-text-color); font-size: 14px; line-height: 1.4; }
  .mi-head { display: flex; justify-content: space-between; align-items: center; }
  .mi-head h3 { margin: 0; }
  .sw { display: flex; gap: 12px; align-items: flex-start; margin: 12px 0; cursor: pointer; }
  .sw span { display: flex; flex-direction: column; }
  .sw small { color: var(--secondary-text-color); }
`;
