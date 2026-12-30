/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Nasze obrazki urządzeń (folder devices/, osobna licencja: devices/LICENSE.md), serwowane przez samą integrację.
 * Dopasowanie jak w aplikacji: obrazek z listy sprzętu, inaczej o nazwie celu kompilacji, inaczej „unknown”.
 * „-duzy” to pełniejszy rysunek tylko do powiększenia.
 */

import { LitElement, html, css } from "./vendor/lit/lit-element.js";

/* model z radia (hwModel) -> nazwa pliku; z device_hardware.json aplikacji */
const BY_MODEL = {
  TLORA_V2: "tlora-v2",
  TLORA_V1: "tlora-v1",
  TLORA_V2_1_1P6: "tlora-v2-1-1_6",
  TBEAM: "tbeam",
  HELTEC_V2_0: "heltec-v2_0",
  TBEAM_V0P7: "tbeam0_7",
  T_ECHO: "t-echo",
  TLORA_V1_1P3: "tlora-v1_3",
  RAK4631: "rak4631",
  HELTEC_V2_1: "heltec-v2_1",
  HELTEC_V1: "heltec-v1",
  LILYGO_TBEAM_S3_CORE: "tbeam-s3-core",
  RAK11200: "rak11200",
  NANO_G1: "nano-g1",
  TLORA_V2_1_1P8: "tlora-v2-1-1_8",
  TLORA_T3_S3: "tlora-t3s3-v1",
  NANO_G1_EXPLORER: "nano-g1-explorer",
  NANO_G2_ULTRA: "nano-g2-ultra",
  WIO_WM1110: "wio-tracker-wm1110",
  STATION_G1: "station-g1",
  RAK11310: "rak11310",
  CANARYONE: "canaryone",
  RP2040_LORA: "rp2040-lora",
  STATION_G2: "station-g2",
  T_ECHO_PLUS: "t-echo_plus",
  DIY_V1: "diy",
  HYDRA: "hydra",
  DR_DEV: "meshtastic-dr-dev",
  M5STACK: "m5stack-core",
  HELTEC_V3: "heltec-v3",
  HELTEC_WSL_V3: "heltec-wsl-v3",
  RPI_PICO: "pico",
  HELTEC_WIRELESS_TRACKER: "heltec-wireless-tracker",
  HELTEC_WIRELESS_TRACKER_V1_0: "heltec-wireless-tracker",
  HELTEC_WIRELESS_PAPER: "heltec-wireless-paper",
  T_DECK: "t-deck",
  T_WATCH_S3: "t-watch-s3",
  PICOMPUTER_S3: "picomputer-s3",
  HELTEC_HT62: "heltec-ht62-esp32c3-sx1262",
  HELTEC_WIRELESS_PAPER_V1_0: "heltec-wireless-paper-v1_0",
  UNPHONE: "unphone",
  CDEBYTE_EORA_S3: "CDEBYTE_EoRa-S3",
  RADIOMASTER_900_BANDIT_NANO: "radiomaster_900_bandit_nano",
  HELTEC_VISION_MASTER_T190: "heltec-vision-master-t190",
  HELTEC_VISION_MASTER_E213: "heltec-vision-master-e213",
  HELTEC_VISION_MASTER_E290: "heltec-vision-master-e290",
  HELTEC_MESH_NODE_T114: "heltec-mesh-node-t114",
  SENSECAP_INDICATOR: "seeed-sensecap-indicator",
  TRACKER_T1000_E: "tracker-t1000-e",
  SEEED_XIAO_S3: "seeed-xiao-s3",
  WISMESH_TAG: "rak_wismesh_tag",
  WISMESH_TAP: "rak-wismeshtap",
  WISMESH_HUB: "rak2560",
  NRF52_PROMICRO_DIY: "promicro",
  XIAO_NRF52_KIT: "seeed_xiao_nrf52_kit",
  THINKNODE_M1: "thinknode_m1",
  THINKNODE_M5: "thinknode_m1",
  THINKNODE_M2: "thinknode_m2",
  MUZI_BASE: "muzi_base",
  HELTEC_MESH_POCKET: "heltec_mesh_pocket",
  SEEED_SOLAR_NODE: "seeed_solar",
  SEEED_WIO_TRACKER_L1: "wio_tracker_l1_case",
  SEEED_WIO_TRACKER_L1_EINK: "wio_tracker_l1_eink",
  NOMADSTAR_METEOR_PRO: "meteor_pro",
  CROWPANEL: "crowpanel_5_0",
  MUZI_R1_NEO: "muzi_r1_neo",
  T_DECK_PRO: "tdeck_pro",
  T_LORA_PAGER: "lilygo-tlora-pager",
  HELTEC_MESH_SOLAR: "heltec-mesh-solar",
  T_ECHO_LITE: "techo_lite",
  M5STACK_C6L: "m5_c6l",
  HELTEC_V4: "heltec_v4",
  HELTEC_V4_R8: "heltec_v4_r8_base",
  RAK3312: "rak_3312",
  M5STACK_CARDPUTER_ADV: "m5stack_cardputer",
  HELTEC_WIRELESS_TRACKER_V2: "heltec_wireless_tracker_v2",
  THINKNODE_M3: "thinknode_m3",
  WISMESH_TAP_V2: "rak-wismesh-tap-v2",
  RAK3401: "rak3401",
  RAK6421: "rak6421",
  THINKNODE_M4: "thinknode_m4",
  THINKNODE_M6: "thinknode_m6",
  MESHSTICK_1262: "meshtasticd_tux",
  TBEAM_1_WATT: "tbeam-1w",
  T5_S3_EPAPER_PRO: "t5s3_epaper",
  MINI_EPAPER_S3: "mini-epaper-s3",
  HELTEC_MESH_NODE_T096: "heltec-t096",
  THINKNODE_M7: "thinknode_m7",
  STATION_G3: "station-g3",
  TLORA_C6: "tlora-c6",
  HELTEC_MESH_NODE_T1: "heltec-meshnode-t1",
  MESH_TRACKER_X1: "seeed_mesh_tracker_x1",
  THINKNODE_M8: "thinknode_m8",
  TBEAM_BPF: "tbeam-bpf",
  THINKNODE_M9: "thinknode_m9",
  T_ECHO_CARD: "t-echo-card",
  T_WATCH_ULTRA: "t-watch-ultra",
  HELTEC_MESH_TOWER_V2: "heltec-mesh-tower-v2",
  MESHNOLOGY_W10: "meshnology_w10",
  HELTEC_RC32: "heltec_rc32",
  HELTEC_RC52: "heltec-rc52",
  HELTEC_RCC6: "heltec_rcc6",
  MESHNOLOGY_W12: "meshnology_w12",
  SEEED_WIO_TRACKER_L1_PRO_1W: "seeed_wio_tracker_l1_pro_1w",
  SEEED_WIO_TRACKER_L2: "seeed_wio_tracker_l2",
  AXIOMETA_GENESIS_MINI: "axiometa-genesis-mini",
  MESHPAGER_X2: "meshpager-x2",
  NODARA: "nodara",
  HELTEC_MESH_POCKET_V2: "heltec-mesh-pocket-v2",
  MESHNOLOGY_W15: "meshnology_w15",
  T_IMPULSE_PLUS: "t-impulse-plus",
};

const LARGE = new Set(["heltec-t096", "heltec-wireless-paper-v1_0", "tlora-t3s3-epaper"]);
const UNKNOWN = "unknown";

const url = (name) => new URL(`./devices/${name}.svg`, import.meta.url).href;

export const hasDeviceModel = (model) => Boolean(model) && model !== "UNSET";

/* Czy mamy własny obrazek tego modelu (na liście węzłów bez niego zostaje ikona). */
export const hasDeviceImage = (model) => Object.hasOwn(BY_MODEL, model || "");

export function deviceImageUrl(model, full = false) {
  const name = hasDeviceImage(model) ? BY_MODEL[model] : UNKNOWN;
  return url(full && LARGE.has(name) ? `${name}-duzy` : name);
}

export function deviceImageFailed(event) {
  const img = event.target;
  console.warn("MT_SW: nie udało się wczytać obrazka urządzenia", img.src);
  const fallback = url(UNKNOWN);
  if (img.src !== fallback) img.src = fallback;
}

/* Obrazek na cały ekran jak w aplikacji; zamyka go dotknięcie, krzyżyk albo Escape. */
class MeshDeviceViewer extends LitElement {
  static get properties() {
    return { model: { type: String }, label: { type: String } };
  }

  constructor() {
    super();
    this._onKey = (event) => {
      if (event.key === "Escape") this._close();
    };
  }

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("keydown", this._onKey);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("keydown", this._onKey);
  }

  _close() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  render() {
    return html`<div class="shade" @click=${() => this._close()}>
      <button aria-label=${this.label || ""} title=${this.label || ""}><ha-icon icon="mdi:close"></ha-icon></button>
      <img src=${deviceImageUrl(this.model, true)} alt=${this.model || ""} @error=${deviceImageFailed} />
    </div>`;
  }

  static get styles() {
    return css`
      .shade { position: fixed; inset: 0; z-index: 1600; box-sizing: border-box; background: var(--card-background-color);
        padding: calc(56px + env(safe-area-inset-top, 0px)) 16px calc(16px + env(safe-area-inset-bottom, 0px)); cursor: pointer; }
      img { display: block; width: 100%; height: 100%; object-fit: contain; }
      button { position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: 8px; width: 40px; height: 40px;
        border: none; border-radius: 50%; background: none; color: var(--primary-text-color); cursor: pointer; }
    `;
  }
}

if (!customElements.get("mesh-device-viewer")) {
  customElements.define("mesh-device-viewer", MeshDeviceViewer);
}
