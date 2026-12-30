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

/* cel kompilacji (małymi literami, z „-”) -> [nazwa urządzenia, obrazek]; z device_hardware.json aplikacji */
const BY_TARGET = {
  "axiometa-genesis-mini": ["Axiometa Genesis Mini", "axiometa-genesis-mini"],
  "canaryone": ["Canary One", "canaryone"],
  "cdebyte-eora-s3": ["EBYTE EoRa-S3", "CDEBYTE_EoRa-S3"],
  "elecrow-adv-24-28-tft": ["Elecrow CrowPanel Adv 2.4/2.8 TFT", "crowpanel_2_4"],
  "elecrow-adv-35-tft": ["Elecrow CrowPanel Adv 3.5 TFT", "crowpanel_3_5"],
  "elecrow-adv1-43-50-70-tft": ["Elecrow CrowPanel Adv 4.3/5.0/7.0 TFT", "crowpanel_5_0"],
  "heltec-ht62-esp32c3-sx1262": ["Heltec HT62", "heltec-ht62-esp32c3-sx1262"],
  "heltec-mesh-node-t096": ["Heltec Mesh Node T096", "heltec-t096"],
  "heltec-mesh-node-t1": ["Heltec Mesh Node T1", "heltec-meshnode-t1"],
  "heltec-mesh-node-t114": ["Heltec Mesh Node T114", "heltec-mesh-node-t114"],
  "heltec-mesh-pocket-10000": ["Heltec MeshPocket", "heltec_mesh_pocket"],
  "heltec-mesh-pocket-5000": ["Heltec MeshPocket", "heltec_mesh_pocket"],
  "heltec-mesh-pocket-v2": ["Heltec MeshPocket V2", "heltec-mesh-pocket-v2"],
  "heltec-mesh-solar": ["Heltec MeshSolar", "heltec-mesh-solar"],
  "heltec-mesh-tower-v2": ["Heltec MeshTower V2", "heltec-mesh-tower-v2"],
  "heltec-rc32": ["Heltec RC32", "heltec_rc32"],
  "heltec-rc52": ["Heltec RC52", "heltec-rc52"],
  "heltec-rcc6": ["Heltec RCC6", "heltec_rcc6"],
  "heltec-v1": ["Heltec V1", "heltec-v1"],
  "heltec-v2-0": ["Heltec V2.0", "heltec-v2_0"],
  "heltec-v2-1": ["Heltec V2.1", "heltec-v2_1"],
  "heltec-v3": ["Heltec V3", "heltec-v3"],
  "heltec-v4": ["Heltec V4", "heltec_v4"],
  "heltec-v4-r8-oled": ["Heltec V4 R8", "heltec_v4_r8_base"],
  "heltec-vision-master-e213": ["Heltec Vision Master E213", "heltec-vision-master-e213"],
  "heltec-vision-master-e290": ["Heltec Vision Master E290", "heltec-vision-master-e290"],
  "heltec-vision-master-t190": ["Heltec Vision Master T190", "heltec-vision-master-t190"],
  "heltec-wireless-paper": ["Heltec Wireless Paper", "heltec-wireless-paper"],
  "heltec-wireless-paper-v1-0": ["Heltec Wireless Paper V1.0", "heltec-wireless-paper-v1_0"],
  "heltec-wireless-tracker": ["Heltec Wireless Tracker V1.1", "heltec-wireless-tracker"],
  "heltec-wireless-tracker-v1-0": ["Heltec Wireless Tracker V1.0", "heltec-wireless-tracker"],
  "heltec-wireless-tracker-v2": ["Heltec Wireless Tracker V2", "heltec_wireless_tracker_v2"],
  "heltec-wsl-v3": ["Heltec Wireless Stick Lite V3", "heltec-wsl-v3"],
  "hydra": ["Hydra", "hydra"],
  "m5stack-cardputer-adv": ["Cardputer Mesh Kit", "m5stack_cardputer"],
  "m5stack-core": ["M5 Stack", "m5stack-core"],
  "m5stack-solar-node": ["M5Stack SolarNode", ""],
  "m5stack-unitc6l": ["M5Stack Unit C6L", "m5_c6l"],
  "makerfabs-nomad-terminal": ["MakerFabs Nomad Terminal", ""],
  "meshnology-w10": ["Meshnology W10", "meshnology_w10"],
  "meshnology-w12": ["Meshnology W12", "meshnology_w12"],
  "meshnology-w15": ["Meshnology W15", "meshnology_w15"],
  "meshtastic-diy-v1": ["DIY V1", "diy"],
  "meshtastic-dr-dev": ["DR-DEV", "meshtastic-dr-dev"],
  "mini-epaper-s3": ["LilyGo Mini E-paper S3", "mini-epaper-s3"],
  "muzi-base": ["muzi BASE DUO/UNO", "muzi_base"],
  "nano-g1": ["Nano G1", "nano-g1"],
  "nano-g1-explorer": ["Nano G1 Explorer", "nano-g1-explorer"],
  "nano-g2-ultra": ["Nano G2 Ultra", "nano-g2-ultra"],
  "native": ["RAK6421 Hat+", "rak6421"],
  "nodara": ["Radioddity Nodara", "nodara"],
  "nrf52-promicro-diy-tcxo": ["NRF52 Pro-micro DIY", "promicro"],
  "pico": ["Raspberry Pi Pico", "pico"],
  "picomputer-s3": ["Pi Computer S3", "picomputer-s3"],
  "picow": ["Raspberry Pi Pico W", "rpipicow"],
  "r1-neo": ["muzi R1 Neo", "muzi_r1_neo"],
  "radiomaster-900-bandit-nano": ["RadioMaster 900 Bandit Nano", "radiomaster_900_bandit_nano"],
  "rak-wismesh-pocket": ["RAK WisMesh Pocket V3", "rak_wismesh_pocket"],
  "rak-wismesh-pod": ["RAKwireless WisMesh Pod", "wismesh_pod"],
  "rak-wismesh-repeater-mini": ["RAK WisMesh Repeater Mini V2", "rak4631"],
  "rak-wismesh-repeater-mini-hp": ["RAK WisMesh Repeater Mini V2 HP", "rak3401"],
  "rak-wismesh-tap-v2": ["RAK WisMesh Tap V2", "rak-wismesh-tap-v2"],
  "rak-wismeshtag": ["RAK WisMesh Tag", "rak_wismesh_tag"],
  "rak-wismeshtap": ["RAK WisMesh Tap", "rak-wismeshtap"],
  "rak11200": ["RAK WisBlock 11200", "rak11200"],
  "rak11310": ["RAK WisBlock 11310", "rak11310"],
  "rak2560": ["RAK WisMesh Repeater", "rak2560"],
  "rak3312": ["RAK WisBlock 3312", "rak_3312"],
  "rak3401-1watt": ["RAK3401 1W", "rak3401"],
  "rak4631": ["RAK WisBlock 4631", "rak4631"],
  "rak4631-nomadstar-meteor-pro": ["NomadStar Meteor Pro", "meteor_pro"],
  "rp2040-lora": ["RP2040 LoRa", "rp2040-lora"],
  "seeed-mesh-tracker-x1": ["Seeed MeshTracker X1", "seeed_mesh_tracker_x1"],
  "seeed-meshpager-x2": ["Seeed MeshPager X2", "meshpager-x2"],
  "seeed-sensecap-indicator": ["Seeed SenseCAP Indicator", "seeed-sensecap-indicator"],
  "seeed-solar-node": ["Seeed SenseCAP Solar Node", "seeed_solar"],
  "seeed-wio-tracker-l1": ["Seeed Wio Tracker L1", "wio_tracker_l1_case"],
  "seeed-wio-tracker-l1-eink": ["Seeed Wio Tracker L1 E-Ink", "wio_tracker_l1_eink"],
  "seeed-wio-tracker-l1-pro-1w": ["Seeed Wio Tracker L1 Pro 1W", "seeed_wio_tracker_l1_pro_1w"],
  "seeed-wio-tracker-l2": ["Seeed Wio Tracker L2", "seeed_wio_tracker_l2"],
  "seeed-xiao-nrf52840-kit": ["Seeed Xiao NRF52840 Kit", "seeed_xiao_nrf52_kit"],
  "seeed-xiao-s3": ["Seeed Xiao ESP32-S3", "seeed-xiao-s3"],
  "station-g1": ["Station G1", "station-g1"],
  "station-g2": ["Station G2", "station-g2"],
  "station-g3": ["Station G3", "station-g3"],
  "t-beam-1w": ["LilyGo T-Beam 1W", "tbeam-1w"],
  "t-beam-bpf": ["LilyGo T-Beam BPF", "tbeam-bpf"],
  "t-deck": ["LILYGO T-Deck", "t-deck"],
  "t-deck-pro": ["LILYGO T-Deck Pro", "tdeck_pro"],
  "t-echo": ["LILYGO T-Echo", "t-echo"],
  "t-echo-card": ["LILYGO T-Echo Card", "t-echo-card"],
  "t-echo-lite": ["LILYGO T-Echo Lite", "techo_lite"],
  "t-echo-plus": ["LILYGO T-Echo Plus", "t-echo_plus"],
  "t-impulse-plus": ["LilyGo T-Impulse Plus", "t-impulse-plus"],
  "t-watch-s3": ["LILYGO T-Watch S3", "t-watch-s3"],
  "t-watch-ultra": ["T-Watch Ultra", "t-watch-ultra"],
  "t5s3-epaper-v1": ["LilyGo T5 E-paper S3 Pro", "t5s3_epaper"],
  "t5s3-epaper-v2": ["LilyGo T5 E-paper S3 Pro V2", "t5s3_epaper_v2"],
  "tbeam": ["LILYGO T-Beam", "tbeam"],
  "tbeam-s3-core": ["LILYGO T-Beam Supreme", "tbeam-s3-core"],
  "tbeam0-7": ["LILYGO T-Beam V0.7", "tbeam0_7"],
  "thinknode-m1": ["Elecrow ThinkNode M1", "thinknode_m1"],
  "thinknode-m2": ["Elecrow ThinkNode M2", "thinknode_m2"],
  "thinknode-m3": ["Elecrow ThinkNode M3", "thinknode_m3"],
  "thinknode-m4": ["Elecrow ThinkNode M4", "thinknode_m4"],
  "thinknode-m5": ["Elecrow ThinkNode M5", "thinknode_m1"],
  "thinknode-m6": ["Elecrow ThinkNode M6", "thinknode_m6"],
  "thinknode-m7": ["Elecrow ThinkNode M7", "thinknode_m7"],
  "thinknode-m8": ["Elecrow ThinkNode M8", "thinknode_m8"],
  "thinknode-m9": ["Elecrow ThinkNode M9", "thinknode_m9"],
  "tlora-c6": ["LilyGo T-Lora C6", "tlora-c6"],
  "tlora-pager": ["LILYGO T-LoRa Pager", "lilygo-tlora-pager"],
  "tlora-t3s3-epaper": ["LILYGO T-LoRa T3-S3 E-Ink", "tlora-t3s3-epaper"],
  "tlora-t3s3-v1": ["LILYGO T-LoRa T3-S3", "tlora-t3s3-v1"],
  "tlora-v1": ["LILYGO T-LoRa V1", "tlora-v1"],
  "tlora-v1-3": ["LILYGO T-LoRa V1.1-1.3", "tlora-v1_3"],
  "tlora-v2": ["LILYGO T-LoRa V2", "tlora-v2"],
  "tlora-v2-1-1-6": ["LILYGO T-LoRa V2.1-1.6", "tlora-v2-1-1_6"],
  "tlora-v2-1-1-8": ["LILYGO T-LoRa V2.1-1.8", "tlora-v2-1-1_8"],
  "tracker-t1000-e": ["Seeed Card Tracker T1000-E", "tracker-t1000-e"],
  "tracksenger": ["TrackSenger (small TFT)", "tracksenger"],
  "tracksenger-lcd": ["TrackSenger (big TFT)", "tracksenger-lcd"],
  "tracksenger-oled": ["TrackSenger (big OLED)", "tracksenger-oled"],
  "unphone": ["unPhone", "unphone"],
  "wio-tracker-wm1110": ["Seeed Wio WM1110 Tracker", "wio-tracker-wm1110"],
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

/* Cele spoza listy aplikacji, które są tą samą albo bliźniaczą płytką -> [nazwa, obrazek]. */
const ALIASES = {
  "heltec-v4-r8": ["Heltec V4 R8", "heltec_v4_r8_base"],
  "feather-diy": ["Feather DIY", "diy"],
  "radiomaster-900-bandit": ["RadioMaster 900 Bandit", "radiomaster_900_bandit_nano"],
  "radiomaster-900-bandit-micro": ["RadioMaster 900 Bandit Micro", "radiomaster_900_bandit_nano"],
  "rak4631-eth-gw": ["RAK4631 Ethernet", "rak4631"],
  "t-deck-pro-v1-1": ["LILYGO T-Deck Pro", "tdeck_pro"],
  "wio-sdk-wm1110": ["Wio WM1110 SDK", "wio-tracker-wm1110"],
  "elecrow-adv1-43-50-70-v15": ["CrowPanel Advance 4.3/5.0/7.0", "crowpanel_5_0"],
};

/* Końcówki nazw, które oznaczają tylko inny ekran albo wariant tej samej płytki. */
const VARIANT = /-(inkhud|tft|oled|eink)$/;

/* Urządzenie po nazwie celu kompilacji, np. z nazwy pliku firmware: { name, image }. */
export function deviceByTarget(target) {
  let key = String(target || "").toLowerCase().replace(/_/g, "-");
  const variants = [];
  let found = null;
  while (key) {
    const entry = (Object.hasOwn(BY_TARGET, key) && BY_TARGET[key]) || (Object.hasOwn(ALIASES, key) && ALIASES[key]);
    if (entry && entry[1]) {
      found = entry;
      break;
    }
    const variant = key.match(VARIANT);
    if (!variant) break;
    variants.unshift(variant[1]);
    key = key.slice(0, variant.index);
  }
  if (!found) return { name: target, image: url(UNKNOWN) };
  const [name, image] = found;
  return {
    name: variants.length ? `${name} (${variants.join(", ")})` : name,
    image: url(LARGE.has(image) ? `${image}-duzy` : image),
  };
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
