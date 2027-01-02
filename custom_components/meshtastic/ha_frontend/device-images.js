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
import { zoomAt, MIN_SCALE, MAX_SCALE } from "./image-viewer.js";
import { addedBoards, boardsFromFiles } from "./release-boards.js";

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
  RAK4631: "rak4631_case",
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
  RAK2560: "rak2560",
  HELTEC_HRU_3601: "heltec-hru-3601",
  STATION_G1: "station-g1",
  RAK11310: "rak11310",
  CANARYONE: "canaryone",
  RP2040_LORA: "rp2040-lora",
  STATION_G2: "station-g2",
  T_ECHO_PLUS: "t-echo_plus",
  PORTDUINO: "portduino",
  DIY_V1: "diy",
  DR_DEV: "meshtastic-dr-dev",
  M5STACK: "m5stack-core",
  HELTEC_V3: "heltec-v3-case",
  HELTEC_WSL_V3: "heltec-wsl-v3",
  RPI_PICO: "pico",
  HELTEC_WIRELESS_TRACKER: "heltec-wireless-tracker",
  HELTEC_WIRELESS_PAPER: "heltec-wireless-paper",
  T_DECK: "t-deck",
  T_WATCH_S3: "t-watch-s3",
  PICOMPUTER_S3: "picomputer-s3",
  HELTEC_HT62: "heltec-ht62-esp32c3-sx1262",
  CHATTER_2: "chatter-2",
  HELTEC_WIRELESS_PAPER_V1_0: "heltec-wireless-paper-v1_0",
  HELTEC_WIRELESS_TRACKER_V1_0: "heltec-wireless-tracker",
  UNPHONE: "unphone",
  CDEBYTE_EORA_S3: "CDEBYTE_EoRa-S3",
  NRF52_PROMICRO_DIY: "promicro",
  RADIOMASTER_900_BANDIT_NANO: "radiomaster_900_bandit_nano",
  HELTEC_CAPSULE_SENSOR_V3: "heltec-capsule-sensor-v3",
  HELTEC_VISION_MASTER_T190: "heltec-vision-master-t190",
  HELTEC_VISION_MASTER_E213: "heltec-vision-master-e213",
  HELTEC_VISION_MASTER_E290: "heltec-vision-master-e290",
  HELTEC_MESH_NODE_T114: "heltec-mesh-node-t114-case",
  SENSECAP_INDICATOR: "seeed-sensecap-indicator",
  TRACKER_T1000_E: "tracker-t1000-e",
  RAK3172: "rak3172",
  WIO_E5: "wio-e5",
  RADIOMASTER_900_BANDIT: "radiomaster-900-bandit",
  M5STACK_COREBASIC: "m5stack-corebasic",
  M5STACK_CORE2: "m5stack-core2",
  RPI_PICO2: "rpi-pico2",
  M5STACK_CORES3: "m5stack-cores3",
  SEEED_XIAO_S3: "seeed-xiao-s3",
  TLORA_C6: "tlora-c6",
  WISMESH_TAP: "rak-wismeshtap",
  XIAO_NRF52_KIT: "seeed_xiao_nrf52_kit",
  THINKNODE_M1: "thinknode_m1",
  THINKNODE_M2: "thinknode_m2",
  T_ETH_ELITE: "t-eth-elite",
  HELTEC_SENSOR_HUB: "heltec-sensor-hub",
  MUZI_BASE: "muzi_base",
  HELTEC_MESH_POCKET: "heltec_mesh_pocket",
  SEEED_SOLAR_NODE: "seeed_solar",
  NOMADSTAR_METEOR_PRO: "meteor_pro",
  CROWPANEL: "crowpanel_7_0",
  SEEED_WIO_TRACKER_L1: "wio_tracker_l1_case",
  SEEED_WIO_TRACKER_L1_EINK: "wio_tracker_l1_eink",
  MUZI_R1_NEO: "muzi_r1_neo",
  T_DECK_PRO: "tdeck_pro",
  T_LORA_PAGER: "lilygo-tlora-pager",
  WISMESH_TAG: "rak_wismesh_tag",
  RAK3312: "rak_3312",
  THINKNODE_M5: "thinknode_m1",
  HELTEC_MESH_SOLAR: "heltec-mesh-solar",
  T_ECHO_LITE: "techo_lite",
  HELTEC_V4: "heltec_v4",
  M5STACK_C6L: "m5_c6l",
  M5STACK_CARDPUTER_ADV: "m5stack_cardputer",
  HELTEC_WIRELESS_TRACKER_V2: "heltec_wireless_tracker_v2",
  T_WATCH_ULTRA: "t-watch-ultra",
  THINKNODE_M3: "thinknode_m3",
  WISMESH_TAP_V2: "rak-wismesh-tap-v2",
  RAK3401: "rak3401",
  RAK6421: "meshtasticd_tux",
  THINKNODE_M4: "thinknode_m4",
  THINKNODE_M6: "thinknode_m6",
  MESHSTICK_1262: "meshstick-1262",
  TBEAM_1_WATT: "tbeam-1w",
  T5_S3_EPAPER_PRO: "t5s3_epaper",
  TBEAM_BPF: "tbeam-bpf",
  MINI_EPAPER_S3: "mini-epaper-s3",
  HELTEC_MESH_NODE_T096: "heltec-t096",
  MESH_TRACKER_X1: "seeed_mesh_tracker_x1",
  THINKNODE_M7: "thinknode_m7",
  THINKNODE_M8: "thinknode_m8",
  THINKNODE_M9: "thinknode_m9",
  HELTEC_V4_R8: "heltec_v4_r8_base",
  HELTEC_MESH_NODE_T1: "heltec-meshnode-t1",
  STATION_G3: "station-g3",
  T_IMPULSE_PLUS: "t-impulse-plus",
  T_ECHO_CARD: "t-echo-card",
  SEEED_WIO_TRACKER_L2: "seeed_wio_tracker_l2",
  HELTEC_MESH_TOWER_V2: "heltec-mesh-tower-v2",
  MESHNOLOGY_W10: "meshnology_w10",
  HELTEC_RC32: "heltec_rc32",
  HELTEC_RC52: "heltec-rc52",
  HELTEC_RCC6: "heltec_rcc6",
  SEEED_WIO_TRACKER_L1_PRO_1W: "seeed_wio_tracker_l1_pro_1w",
  MESHNOLOGY_W12: "meshnology_w12",
  MESHPAGER_X2: "meshpager-x2",
  T_CONNECT_PRO: "t-connect-pro",
  AXIOMETA_GENESIS_MINI: "axiometa-genesis-mini",
  MAKERFABS_NOMAD_TERMINAL: "makerfabs-nomad-terminal",
  NODARA: "nodara",
  HELTEC_MESH_POCKET_V2: "heltec-mesh-pocket-v2",
  MESHNOLOGY_W15: "meshnology_w15",
  M5STACK_SOLAR_NODE: "m5stack-solar-node",
};

/* cel kompilacji (małymi literami, z „-”) -> [nazwa urządzenia, obrazek, architektura]; z device_hardware.json aplikacji */
const BY_TARGET = {
  "tlora-v2": ["LILYGO T-LoRa V2", "tlora-v2", "esp32"],
  "tlora-v1": ["LILYGO T-LoRa V1", "tlora-v1", "esp32"],
  "tlora-v2-1-1-6": ["LILYGO T-LoRa V2.1-1.6", "tlora-v2-1-1_6", "esp32"],
  "tbeam": ["LILYGO T-Beam", "tbeam", "esp32"],
  "heltec-v2-0": ["Heltec V2.0", "heltec-v2_0", "esp32"],
  "tbeam0-7": ["LILYGO T-Beam V0.7", "tbeam0_7", "esp32"],
  "t-echo": ["LILYGO T-Echo", "t-echo", "nrf52840"],
  "tlora-v1-3": ["LILYGO T-LoRa V1.1-1.3", "tlora-v1_3", "esp32"],
  "rak4631": ["RAK WisBlock 4631", "rak4631_case", "nrf52840"],
  "heltec-v2-1": ["Heltec V2.1", "heltec-v2_1", "esp32"],
  "heltec-v1": ["Heltec V1", "heltec-v1", "esp32"],
  "tbeam-s3-core": ["LILYGO T-Beam Supreme", "tbeam-s3-core", "esp32-s3"],
  "rak11200": ["RAK WisBlock 11200", "rak11200", "esp32"],
  "nano-g1": ["Nano G1", "nano-g1", "esp32"],
  "tlora-v2-1-1-8": ["LILYGO T-LoRa V2.1-1.8", "tlora-v2-1-1_8", "esp32"],
  "tlora-t3s3-v1": ["LILYGO T-LoRa T3-S3", "tlora-t3s3-v1", "esp32-s3"],
  "tlora-t3s3-epaper": ["LILYGO T-LoRa T3-S3 E-Ink", "tlora-t3s3-epaper", "esp32-s3"],
  "nano-g1-explorer": ["Nano G1 Explorer", "nano-g1-explorer", "esp32"],
  "nano-g2-ultra": ["Nano G2 Ultra", "nano-g2-ultra", "nrf52840"],
  "wio-tracker-wm1110": ["Seeed Wio WM1110 Tracker", "wio-tracker-wm1110", "nrf52840"],
  "station-g1": ["Station G1", "station-g1", "esp32"],
  "rak11310": ["RAK WisBlock 11310", "rak11310", "rp2040"],
  "canaryone": ["Canary One", "canaryone", "nrf52840"],
  "rp2040-lora": ["RP2040 LoRa", "rp2040-lora", "rp2040"],
  "station-g2": ["Station G2", "station-g2", "esp32-s3"],
  "t-echo-plus": ["LILYGO T-Echo Plus", "t-echo_plus", "nrf52840"],
  "meshtastic-diy-v1": ["DIY V1", "diy", "esp32"],
  "hydra": ["Hydra", "hydra", "esp32"],
  "meshtastic-dr-dev": ["DR-DEV", "meshtastic-dr-dev", "esp32"],
  "m5stack-core": ["M5 Stack", "m5stack-core", "esp32"],
  "heltec-v3": ["Heltec V3", "heltec-v3-case", "esp32-s3"],
  "heltec-wsl-v3": ["Heltec Wireless Stick Lite V3", "heltec-wsl-v3", "esp32-s3"],
  "pico": ["Raspberry Pi Pico", "pico", "rp2040"],
  "picow": ["Raspberry Pi Pico W", "rpipicow", "rp2040"],
  "heltec-wireless-tracker": ["Heltec Wireless Tracker V1.1", "heltec-wireless-tracker", "esp32-s3"],
  "heltec-wireless-tracker-v1-0": ["Heltec Wireless Tracker V1.0", "heltec-wireless-tracker", "esp32-s3"],
  "heltec-wireless-paper": ["Heltec Wireless Paper", "heltec-wireless-paper", "esp32-s3"],
  "t-deck": ["LILYGO T-Deck", "t-deck", "esp32-s3"],
  "t-watch-s3": ["LILYGO T-Watch S3", "t-watch-s3", "esp32-s3"],
  "picomputer-s3": ["Pi Computer S3", "picomputer-s3", "esp32-s3"],
  "heltec-ht62-esp32c3-sx1262": ["Heltec HT62", "heltec-ht62-esp32c3-sx1262", "esp32-c3"],
  "heltec-wireless-paper-v1-0": ["Heltec Wireless Paper V1.0", "heltec-wireless-paper-v1_0", "esp32-s3"],
  "unphone": ["unPhone", "unphone", "esp32-s3"],
  "tracksenger": ["TrackSenger (small TFT)", "tracksenger", "esp32-s3"],
  "tracksenger-lcd": ["TrackSenger (big TFT)", "tracksenger-lcd", "esp32-s3"],
  "tracksenger-oled": ["TrackSenger (big OLED)", "tracksenger-oled", "esp32-s3"],
  "cdebyte-eora-s3": ["EBYTE EoRa-S3", "CDEBYTE_EoRa-S3", "esp32-s3"],
  "radiomaster-900-bandit-nano": ["RadioMaster 900 Bandit Nano", "radiomaster_900_bandit_nano", "esp32"],
  "heltec-vision-master-t190": ["Heltec Vision Master T190", "heltec-vision-master-t190", "esp32-s3"],
  "heltec-vision-master-e213": ["Heltec Vision Master E213", "heltec-vision-master-e213", "esp32-s3"],
  "heltec-vision-master-e290": ["Heltec Vision Master E290", "heltec-vision-master-e290", "esp32-s3"],
  "heltec-mesh-node-t114": ["Heltec Mesh Node T114", "heltec-mesh-node-t114-case", "nrf52840"],
  "seeed-sensecap-indicator": ["Seeed SenseCAP Indicator", "seeed-sensecap-indicator", "esp32-s3"],
  "tracker-t1000-e": ["Seeed Card Tracker T1000-E", "tracker-t1000-e", "nrf52840"],
  "seeed-xiao-s3": ["Seeed Xiao ESP32-S3", "seeed-xiao-s3", "esp32-s3"],
  "rak-wismeshtag": ["RAK WisMesh Tag", "rak_wismesh_tag", "nrf52840"],
  "rak-wismeshtap": ["RAK WisMesh Tap", "rak-wismeshtap", "nrf52840"],
  "rak2560": ["RAK WisMesh Repeater", "rak2560", "nrf52840"],
  "nrf52-promicro-diy-tcxo": ["NRF52 Pro-micro DIY", "promicro", "nrf52840"],
  "seeed-xiao-nrf52840-kit": ["Seeed Xiao NRF52840 Kit", "seeed_xiao_nrf52_kit", "nrf52840"],
  "thinknode-m1": ["Elecrow ThinkNode M1", "thinknode_m1", "nrf52840"],
  "thinknode-m5": ["Elecrow ThinkNode M5", "thinknode_m1", "esp32-s3"],
  "thinknode-m2": ["Elecrow ThinkNode M2", "thinknode_m2", "esp32-s3"],
  "muzi-base": ["muzi BASE DUO/UNO", "muzi_base", "nrf52840"],
  "heltec-mesh-pocket-10000": ["Heltec MeshPocket", "heltec_mesh_pocket", "nrf52840"],
  "heltec-mesh-pocket-5000": ["Heltec MeshPocket", "heltec_mesh_pocket", "nrf52840"],
  "seeed-solar-node": ["Seeed SenseCAP Solar Node", "seeed_solar", "nrf52840"],
  "seeed-wio-tracker-l1": ["Seeed Wio Tracker L1", "wio_tracker_l1_case", "nrf52840"],
  "seeed-wio-tracker-l1-eink": ["Seeed Wio Tracker L1 E-Ink", "wio_tracker_l1_eink", "nrf52840"],
  "rak4631-nomadstar-meteor-pro": ["NomadStar Meteor Pro", "meteor_pro", "nrf52840"],
  "elecrow-adv1-43-50-70-tft": ["Elecrow CrowPanel Adv 4.3/5.0/7.0 TFT", "crowpanel_7_0", "esp32-s3"],
  "elecrow-adv-24-28-tft": ["Elecrow CrowPanel Adv 2.4/2.8 TFT", "crowpanel_2_8", "esp32-s3"],
  "elecrow-adv-35-tft": ["Elecrow CrowPanel Adv 3.5 TFT", "crowpanel_3_5", "esp32-s3"],
  "r1-neo": ["muzi R1 Neo", "muzi_r1_neo", "nrf52840"],
  "t-deck-pro": ["LILYGO T-Deck Pro", "tdeck_pro", "esp32-s3"],
  "tlora-pager": ["LILYGO T-LoRa Pager", "lilygo-tlora-pager", "esp32-s3"],
  "heltec-mesh-solar": ["Heltec MeshSolar", "heltec-mesh-solar", "nrf52840"],
  "t-echo-lite": ["LILYGO T-Echo Lite", "techo_lite", "nrf52840"],
  "m5stack-unitc6l": ["M5Stack Unit C6L", "m5_c6l", "esp32-c6"],
  "heltec-v4": ["Heltec V4", "heltec_v4", "esp32-s3"],
  "heltec-v4-r8-oled": ["Heltec V4 R8", "heltec_v4_r8_base", "esp32-s3"],
  "rak3312": ["RAK WisBlock 3312", "rak_3312", "esp32-s3"],
  "m5stack-cardputer-adv": ["Cardputer Mesh Kit", "m5stack_cardputer", "esp32-s3"],
  "heltec-wireless-tracker-v2": ["Heltec Wireless Tracker V2", "heltec_wireless_tracker_v2", "esp32-s3"],
  "thinknode-m3": ["Elecrow ThinkNode M3", "thinknode_m3", "nrf52840"],
  "rak-wismesh-tap-v2": ["RAK WisMesh Tap V2", "rak-wismesh-tap-v2", "esp32-s3"],
  "rak3401-1watt": ["RAK3401 1W", "rak3401", "nrf52840"],
  "native": ["RAK6421 Hat+", "meshtasticd_tux", "portduino"],
  "thinknode-m4": ["Elecrow ThinkNode M4", "thinknode_m4", "nrf52840"],
  "thinknode-m6": ["Elecrow ThinkNode M6", "thinknode_m6", "nrf52840"],
  "t-beam-1w": ["LilyGo T-Beam 1W", "tbeam-1w", "esp32-s3"],
  "t5s3-epaper-v1": ["LilyGo T5 E-paper S3 Pro", "t5s3_epaper", "esp32-s3"],
  "t5s3-epaper-v2": ["LilyGo T5 E-paper S3 Pro V2", "t5s3_epaper_v2", "esp32-s3"],
  "mini-epaper-s3": ["LilyGo Mini E-paper S3", "mini-epaper-s3", "esp32-s3"],
  "heltec-mesh-node-t096": ["Heltec Mesh Node T096", "heltec-t096", "nrf52840"],
  "thinknode-m7": ["Elecrow ThinkNode M7", "thinknode_m7", "esp32-s3"],
  "station-g3": ["Station G3", "station-g3", "esp32-s3"],
  "tlora-c6": ["LilyGo T-Lora C6", "tlora-c6", "esp32-c6"],
  "heltec-mesh-node-t1": ["Heltec Mesh Node T1", "heltec-meshnode-t1", "nrf52840"],
  "seeed-mesh-tracker-x1": ["Seeed MeshTracker X1", "seeed_mesh_tracker_x1", "nrf52840"],
  "thinknode-m8": ["Elecrow ThinkNode M8", "thinknode_m8", "nrf52840"],
  "t-beam-bpf": ["LilyGo T-Beam BPF", "tbeam-bpf", "esp32-s3"],
  "thinknode-m9": ["Elecrow ThinkNode M9", "thinknode_m9", "esp32-s3"],
  "t-echo-card": ["LILYGO T-Echo Card", "t-echo-card", "nrf52840"],
  "t-watch-ultra": ["T-Watch Ultra", "t-watch-ultra", "esp32-s3"],
  "heltec-mesh-tower-v2": ["Heltec MeshTower V2", "heltec-mesh-tower-v2", "nrf52840"],
  "meshnology-w10": ["Meshnology W10", "meshnology_w10", "esp32-s3"],
  "heltec-rc32": ["Heltec RC32", "heltec_rc32", "esp32-s3"],
  "heltec-rc52": ["Heltec RC52", "heltec-rc52", "nrf52840"],
  "heltec-rcc6": ["Heltec RCC6", "heltec_rcc6", "esp32-c6"],
  "meshnology-w12": ["Meshnology W12", "meshnology_w12", "esp32-s3"],
  "seeed-wio-tracker-l1-pro-1w": ["Seeed Wio Tracker L1 Pro 1W", "seeed_wio_tracker_l1_pro_1w", "nrf52840"],
  "rak-wismesh-pocket": ["RAK WisMesh Pocket V3", "rak_wismesh_pocket", "nrf52840"],
  "rak-wismesh-repeater-mini": ["RAK WisMesh Repeater Mini V2", "rak4631_case", "nrf52840"],
  "rak-wismesh-repeater-mini-hp": ["RAK WisMesh Repeater Mini V2 HP", "rak3401", "nrf52840"],
  "seeed-wio-tracker-l2": ["Seeed Wio Tracker L2", "seeed_wio_tracker_l2", "esp32-s3"],
  "axiometa-genesis-mini": ["Axiometa Genesis Mini", "axiometa-genesis-mini", "esp32-s3"],
  "seeed-meshpager-x2": ["Seeed MeshPager X2", "meshpager-x2", "esp32-s3"],
  "nodara": ["Radioddity Nodara", "nodara", "nrf52840"],
  "rak-wismesh-pod": ["RAKwireless WisMesh Pod", "wismesh_pod", "nrf52840"],
  "heltec-mesh-pocket-v2": ["Heltec MeshPocket V2", "heltec-mesh-pocket-v2", "nrf52840"],
  "meshnology-w15": ["Meshnology W15", "meshnology_w15", "esp32-s3"],
  "t-impulse-plus": ["LilyGo T-Impulse Plus", "t-impulse-plus", "nrf52840"],
  "m5stack-solar-node": ["M5Stack SolarNode", "m5stack-solar-node", "esp32-s3"],
  "makerfabs-nomad-terminal": ["MakerFabs Nomad Terminal", "makerfabs-nomad-terminal", "esp32-s3"],
  "chatter2": ["CircuitMess Chatter 2", "chatter-2", "esp32"],
  "heltec-hru-3601": ["Heltec HRU-3601", "heltec-hru-3601", "esp32-c3"],
  "heltec-capsule-sensor-v3": ["Heltec Capsule Sensor V3", "heltec-capsule-sensor-v3", "esp32-s3"],
  "heltec-sensor-hub": ["Heltec Sensor Hub", "heltec-sensor-hub", "esp32-s3"],
  "m5stack-cores3": ["M5Stack CoreS3", "m5stack-cores3", "esp32-s3"],
  "t-eth-elite": ["LILYGO T-ETH Elite", "t-eth-elite", "esp32-s3"],
  "hackaday-communicator": ["Hackaday Communicator", "hackaday-communicator", "esp32-s3"],
  "thinknode-g3": ["ELECROW ThinkNode G3", "thinknode_g3", "esp32-s3"],
  "feather-diy": ["Feather DIY (nRF52840)", "feather_diy", "nrf52840"],
  "m5stack-coreink": ["M5Stack CoreInk", "m5stack-coreink", "esp32"],
  "radiomaster-900-bandit": ["RadioMaster 900 Bandit", "radiomaster-900-bandit", "esp32"],
  "radiomaster-900-bandit-micro": ["RadioMaster 900 Bandit Micro", "radiomaster_900_bandit_micro", "esp32"],
  "tlora-v3-3-0-tcxo": ["LILYGO T-LoRa V2.1-1.6 TCXO", "tlora-v3-3-0-tcxo", "esp32"],
  "wio-sdk-wm1110": ["Seeed Wio-WM1110 Dev Kit", "", "nrf52840"],
};

/* wszystkie nasze rysunki i cele dzielące jeden rysunek; tabele odtwarza scripts/device_images.py */
const DRAWINGS = new Set([
  "CDEBYTE_EoRa-S3",
  "CDEBYTE_EoRa-S3-duzy",
  "axiometa-genesis-mini",
  "axiometa-genesis-mini-duzy",
  "canaryone",
  "chatter-2",
  "crowpanel_2_4",
  "crowpanel_2_8",
  "crowpanel_3_5",
  "crowpanel_5_0",
  "crowpanel_7_0",
  "diy",
  "diy-duzy",
  "feather_diy",
  "feather_diy-duzy",
  "hackaday-communicator",
  "heltec-capsule-sensor-v3",
  "heltec-hru-3601",
  "heltec-ht62-esp32c3-sx1262",
  "heltec-ht62-esp32c3-sx1262-duzy",
  "heltec-mesh-node-t114",
  "heltec-mesh-node-t114-case",
  "heltec-mesh-pocket-v2",
  "heltec-mesh-solar",
  "heltec-mesh-solar-duzy",
  "heltec-mesh-tower-v2",
  "heltec-meshnode-t1",
  "heltec-rc52",
  "heltec-sensor-hub",
  "heltec-t096",
  "heltec-t096-duzy",
  "heltec-v1",
  "heltec-v1-duzy",
  "heltec-v2_0",
  "heltec-v2_0-duzy",
  "heltec-v2_1",
  "heltec-v2_1-duzy",
  "heltec-v3",
  "heltec-v3-case",
  "heltec-v3-duzy",
  "heltec-vision-master-e213",
  "heltec-vision-master-e290",
  "heltec-vision-master-t190",
  "heltec-wireless-paper",
  "heltec-wireless-paper-v1_0",
  "heltec-wireless-paper-v1_0-duzy",
  "heltec-wireless-tracker",
  "heltec-wireless-tracker-duzy",
  "heltec-wsl-v3",
  "heltec-wsl-v3-duzy",
  "heltec_mesh_pocket",
  "heltec_rc32",
  "heltec_rcc6",
  "heltec_v4",
  "heltec_v4-duzy",
  "heltec_v4_r8_base",
  "heltec_v4_r8_base-duzy",
  "heltec_wireless_tracker_v2",
  "heltec_wireless_tracker_v2-duzy",
  "hydra",
  "hydra-duzy",
  "lilygo-tlora-pager",
  "m5_c6l",
  "m5stack-core",
  "m5stack-core2",
  "m5stack-corebasic",
  "m5stack-coreink",
  "m5stack-cores3",
  "m5stack-solar-node",
  "m5stack_cardputer",
  "makerfabs-nomad-terminal",
  "meshnology_w10",
  "meshnology_w10-duzy",
  "meshnology_w12",
  "meshnology_w12-duzy",
  "meshnology_w15",
  "meshpager-x2",
  "meshstick-1262",
  "meshtastic-dr-dev",
  "meshtastic-dr-dev-duzy",
  "meshtasticd_tux",
  "meteor_pro",
  "mini-epaper-s3",
  "muzi_base",
  "muzi_base-duzy",
  "muzi_r1_neo",
  "nano-g1",
  "nano-g1-explorer",
  "nano-g2-ultra",
  "nodara",
  "pico",
  "pico-duzy",
  "pico2w",
  "pico2w-duzy",
  "picomputer-s3",
  "portduino",
  "portduino-duzy",
  "promicro",
  "promicro-duzy",
  "radiomaster-900-bandit",
  "radiomaster_900_bandit_micro",
  "radiomaster_900_bandit_nano",
  "rak-wismesh-tap-v2",
  "rak-wismeshtap",
  "rak11200",
  "rak11200-duzy",
  "rak11310",
  "rak11310-duzy",
  "rak2560",
  "rak3172",
  "rak3172-duzy",
  "rak3401",
  "rak3401-duzy",
  "rak4631",
  "rak4631-duzy",
  "rak4631_case",
  "rak6421",
  "rak6421-duzy",
  "rak_3312",
  "rak_3312-duzy",
  "rak_wismesh_dongle",
  "rak_wismesh_pocket",
  "rak_wismesh_tag",
  "rp2040-lora",
  "rp2040-lora-duzy",
  "rpi-pico2",
  "rpi-pico2-duzy",
  "rpipicow",
  "rpipicow-duzy",
  "seeed-sensecap-indicator",
  "seeed-xiao-s3",
  "seeed-xiao-s3-duzy",
  "seeed_mesh_tracker_x1",
  "seeed_solar",
  "seeed_wio_tracker_l1_pro_1w",
  "seeed_wio_tracker_l2",
  "seeed_xiao_nrf52_kit",
  "seeed_xiao_nrf52_kit-duzy",
  "seeed_xiao_rp2040",
  "seeed_xiao_rp2040-duzy",
  "seeed_xiao_rp2350",
  "seeed_xiao_rp2350-duzy",
  "station-g1",
  "station-g2",
  "station-g3",
  "station-g3-duzy",
  "t-connect-pro",
  "t-deck",
  "t-echo",
  "t-echo-card",
  "t-echo_plus",
  "t-eth-elite",
  "t-impulse-plus",
  "t-watch-s3",
  "t-watch-ultra",
  "t5s3_epaper",
  "t5s3_epaper_v2",
  "tbeam",
  "tbeam-1w",
  "tbeam-1w-duzy",
  "tbeam-bpf",
  "tbeam-bpf-duzy",
  "tbeam-duzy",
  "tbeam-s3-core",
  "tbeam-s3-core-duzy",
  "tbeam0_7",
  "tbeam0_7-duzy",
  "tdeck_pro",
  "techo_lite",
  "thinknode_g3",
  "thinknode_m1",
  "thinknode_m2",
  "thinknode_m3",
  "thinknode_m4",
  "thinknode_m6",
  "thinknode_m7",
  "thinknode_m8",
  "thinknode_m9",
  "tlora-c6",
  "tlora-c6-duzy",
  "tlora-t3s3-epaper",
  "tlora-t3s3-epaper-duzy",
  "tlora-t3s3-v1",
  "tlora-t3s3-v1-duzy",
  "tlora-v1",
  "tlora-v1-duzy",
  "tlora-v1_3",
  "tlora-v1_3-duzy",
  "tlora-v2",
  "tlora-v2-1-1_6",
  "tlora-v2-1-1_6-duzy",
  "tlora-v2-1-1_8",
  "tlora-v2-1-1_8-duzy",
  "tlora-v2-duzy",
  "tlora-v3-3-0-tcxo",
  "tlora-v3-3-0-tcxo-duzy",
  "tracker-t1000-e",
  "tracksenger",
  "tracksenger-lcd",
  "tracksenger-oled",
  "unknown",
  "unphone",
  "wio-e5",
  "wio-e5-duzy",
  "wio-tracker-wm1110",
  "wio-tracker-wm1110-duzy",
  "wio_tracker_l1_case",
  "wio_tracker_l1_eink",
  "wio_tracker_l1_eink-duzy",
  "wismesh_pod",
  "xiao_nrf54l15",
  "xiao_nrf54l15-duzy"
]);
const DRAWING_OF_TARGET = {
  "xiao_nrf54l15_lr2021": "xiao_nrf54l15"
};
const UNKNOWN = "unknown";

/* Jak w aplikacji: dla urządzeń narysowanych w obu wersjach pokazujemy obudowę (domyślnie) albo samą płytkę.
   Wybór zapisany w Home Assistancie (po restarcie i w każdej przeglądarce ten sam); kopia w przeglądarce,
   żeby obrazki od razu były właściwe. */
const PICTURE_KEY = "mtsw-device-pictures";

export function boardPictures() {
  try {
    return localStorage.getItem(PICTURE_KEY) === "board";
  } catch (err) {
    return false;
  }
}

export function setBoardPictures(board) {
  try {
    localStorage.setItem(PICTURE_KEY, board ? "board" : "case");
  } catch (err) {
    console.warn("MT_SW: nie udało się zapisać wyboru obrazków urządzeń", err);
  }
  console.info("MT_SW: obrazki urządzeń", board ? "jako płytki" : "w obudowie");
  window.dispatchEvent(new CustomEvent("mtsw-display-prefs"));
}

export async function saveBoardPictures(hass, board) {
  setBoardPictures(board);
  try {
    await hass.callWS({ type: "meshtastic/ui_settings_set", settings: { device_boards: board } });
  } catch (err) {
    console.warn("MT_SW: nie udało się zapisać wyboru obrazków w Home Assistancie", err);
  }
}

/* Przy otwarciu panelu: bierzemy wybór z Home Assistanta; dawny wybór z samej przeglądarki przenosimy tam. */
export async function syncBoardPictures(hass) {
  try {
    const saved = (await hass.callWS({ type: "meshtastic/ui_settings" }))?.settings?.device_boards;
    if (typeof saved === "boolean") {
      if (saved !== boardPictures()) setBoardPictures(saved);
    } else if (boardPictures()) {
      await saveBoardPictures(hass, true);
    }
  } catch (err) {
    console.warn("MT_SW: nie udało się odczytać wyboru obrazków z Home Assistanta", err);
  }
}

/* Który z dwóch rysunków jednego urządzenia; gdy mamy tylko jeden, zostaje on. */
function chosenDrawing(name) {
  const full = name.endsWith("-duzy") ? "-duzy" : "";
  const board = name.slice(0, name.length - full.length).replace(/[-_]case$/, "");
  const wanted = boardPictures() ? [board] : [`${board}-case`, `${board}_case`];
  const found = wanted.find((n) => DRAWINGS.has(n));
  if (!found) return name;
  return full && DRAWINGS.has(`${found}-duzy`) ? `${found}-duzy` : found;
}

const url = (name) => new URL(`./devices/${chosenDrawing(name)}.svg`, import.meta.url).href;

export const hasDeviceModel = (model) => Boolean(model) && model !== "UNSET";

/* Czy mamy własny obrazek tego modelu (na liście węzłów bez niego zostaje ikona). */
export const hasDeviceImage = (model) => Object.hasOwn(BY_MODEL, model || "");

export function deviceImageUrl(model, full = false, target = "") {
  // cel kompilacji radia rozróżnia płytki o wspólnym modelu
  const name = (target && deviceByTarget(target).drawing) || (hasDeviceImage(model) ? BY_MODEL[model] : UNKNOWN);
  return url(full && DRAWINGS.has(`${name}-duzy`) ? `${name}-duzy` : name);
}

/* Dwa widoki pełnego ekranu, jak w aplikacji: samo urządzenie i rysunek z opisami pinów i części (described).
   Płytkę w obudowie opisujemy na rysunku samej płytki. */
const FRONT_AND_BACK = new Set(["heltec-t096", "heltec-wireless-paper-v1_0", "tlora-t3s3-epaper"]);

export function devicePictures(model, target = "") {
  const name = (target && deviceByTarget(target).drawing) || (hasDeviceImage(model) ? BY_MODEL[model] : UNKNOWN);
  const board = name.replace(/[-_]case$/, "");
  const labelled = !FRONT_AND_BACK.has(board) && DRAWINGS.has(`${board}-duzy`);
  return {
    alone: deviceImageUrl(model, !labelled, target),
    described: labelled ? new URL(`./devices/${board}-duzy.svg`, import.meta.url).href : "",
  };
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

/* Płytki znane tylko z plików wydań (patrz release-boards.js). */
const FROM_RELEASES = {};

export function addReleaseFiles(names, connectedTarget = "") {
  const modelOf = (entry) => Object.keys(BY_MODEL).find((model) => BY_MODEL[model] === entry[1]) || "";
  Object.assign(FROM_RELEASES, addedBoards(boardsFromFiles(names), BY_TARGET, {
    aliases: ALIASES,
    modelOf,
    drawingOf: (target) => (DRAWINGS.has(target) ? target : ""),
    connected: deviceArchitecture(connectedTarget),
  }));
}

/* Urządzenie po nazwie celu kompilacji, np. z nazwy pliku firmware: { name, image, known }. */
export function deviceByTarget(target) {
  const raw = String(target || "").toLowerCase();
  let key = raw.replace(/_/g, "-");
  if (Object.hasOwn(FROM_RELEASES, key)) {
    const [name, image] = FROM_RELEASES[key];
    return { name, image: url(image || UNKNOWN), known: Boolean(image), drawing: image };
  }
  // płytka spoza listy, ale z rysunkiem nazwanym jak cel
  const drawing = [raw, DRAWING_OF_TARGET[raw], key].find((n) => DRAWINGS.has(n));
  const variants = [];
  let found = null;
  while (key) {
    const entry = (Object.hasOwn(BY_TARGET, key) && BY_TARGET[key]) || (Object.hasOwn(ALIASES, key) && ALIASES[key]);
    if (entry && entry[1]) {
      found = entry;
      break;
    }
    if (drawing && !variants.length) break;
    const variant = key.match(VARIANT);
    if (!variant) break;
    variants.unshift(variant[1]);
    key = key.slice(0, variant.index);
  }
  if (!found) return { name: target, image: url(drawing || UNKNOWN), known: Boolean(drawing), drawing: drawing || "" };
  const [name, image] = found;
  return { name: variants.length ? `${name} (${variants.join(", ")})` : name || target, image: url(image), known: true, drawing: image };
}

/* Producent z nazwy płytki, jak w aplikacji (deviceBrand). */
const BRANDS = [
  [/^(lilygo|t-echo|t-beam|t-deck|t-watch|ttgo|t3s3|t-lora)/i, "LILYGO"],
  [/^rak/i, "RAK"],
  [/^heltec/i, "Heltec"],
  [/^(seeed|xiao|wio|sensecap)/i, "Seeed"],
  [/^(thinknode|crowpanel|elecrow)/i, "Elecrow"],
  [/^(m5|cardputer)/i, "M5Stack"],
  [/^(raspberry|pi |pico|rp2040)/i, "Raspberry Pi"],
  [/^(nano g|station g)/i, "B&Q Consulting"],
];
const OTHER_BRAND = "—";

function brandOf(name) {
  const alias = BRANDS.find(([pattern]) => pattern.test(name));
  if (alias) return alias[1];
  const first = name.split(" ")[0];
  return first.length >= 3 && /\p{L}/u.test(first) ? first : OTHER_BRAND;
}

export function deviceArchitecture(target) {
  const key = String(target || "").toLowerCase().replace(/_/g, "-");
  const entry = (Object.hasOwn(BY_TARGET, key) && BY_TARGET[key]) || FROM_RELEASES[key];
  return entry ? entry[2] : "";
}

/* Modele do wyboru jak w aplikacji: z listy sprzętu, o tej architekturze (bez niej: wszystkie, które da się
   zaktualizować), pod nazwami producentów. Zwraca [[producent, [{ target, name }]]]. */
export function deviceModels(architecture) {
  const groups = new Map();
  for (const [target, [name, , arch]] of Object.entries({ ...FROM_RELEASES, ...BY_TARGET })) {
    if (!name || (architecture ? arch !== architecture : !/^(esp32|nrf52|rp2040)/.test(arch))) continue;
    const brand = brandOf(name);
    if (!groups.has(brand)) groups.set(brand, []);
    groups.get(brand).push({ target, name });
  }
  const order = (a, b) => a.toLowerCase().localeCompare(b.toLowerCase());
  return [...groups]
    .sort(([a], [b]) => (a === OTHER_BRAND) - (b === OTHER_BRAND) || order(a, b))
    .map(([brand, list]) => [brand, list.sort((x, y) => order(x.name, y.name))]);
}

export function deviceImageFailed(event) {
  const img = event.target;
  console.warn("MT_SW: nie udało się wczytać obrazka urządzenia", img.src);
  const fallback = url(UNKNOWN);
  if (img.src !== fallback) img.src = fallback;
}

const BUTTON_STEP = 1.5;
const WHEEL_STEP = 1.2;

/* Obrazek na cały ekran jak w aplikacji: powiększanie przyciskami, dwoma palcami i kółkiem myszy, przesuwanie
   przeciąganiem. Zamyka go tylko krzyżyk albo Escape. Gdzie mamy opisy, przycisk z listą je pokazuje i chowa. */
class MeshDeviceViewer extends LitElement {
  static get properties() {
    return { model: { type: String }, target: { type: String }, label: { type: String }, _view: { state: true }, _labels: { state: true } };
  }

  constructor() {
    super();
    this._view = { scale: 1, x: 0, y: 0 };
    this._labels = false;
    this._pointers = new Map();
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

  /* Punkt liczony od środka pola z obrazkiem. */
  _fromCenter(clientX, clientY) {
    const box = this.renderRoot.querySelector(".stage").getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  }

  /* Zmiana wielkości wokół punktu i przesunięcie; obrazek nie ucieka poza pole. */
  _move(factor, around = { x: 0, y: 0 }, pan = { x: 0, y: 0 }) {
    const next = zoomAt(this._view, factor, around.x, around.y);
    const stage = this.renderRoot.querySelector(".stage");
    const maxX = (stage.clientWidth * (next.scale - 1)) / 2;
    const maxY = (stage.clientHeight * (next.scale - 1)) / 2;
    this._view = {
      scale: next.scale,
      x: Math.min(maxX, Math.max(-maxX, next.x + pan.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y + pan.y)),
    };
  }

  _toggleLabels() {
    this._labels = !this._labels;
    this._view = { scale: 1, x: 0, y: 0 };
    console.info("MT_SW: opisy na rysunku urządzenia", this._labels ? "pokazane" : "ukryte");
  }

  _onWheel(event) {
    event.preventDefault();
    this._move(event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP, this._fromCenter(event.clientX, event.clientY));
  }

  _onPointerDown(event) {
    this._pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  _onPointerMove(event) {
    const previous = this._pointers.get(event.pointerId);
    if (!previous) return;
    const before = [...this._pointers.values()];
    this._pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = [...this._pointers.values()];
    if (after.length === 1) {
      this._move(1, undefined, { x: event.clientX - previous.x, y: event.clientY - previous.y });
    } else if (after.length === 2) {
      const span = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y);
      const middle = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const was = middle(before);
      const now = middle(after);
      if (span(before) > 0) {
        this._move(span(after) / span(before), this._fromCenter(was.x, was.y), { x: now.x - was.x, y: now.y - was.y });
      }
    }
  }

  _onPointerUp(event) {
    this._pointers.delete(event.pointerId);
  }

  render() {
    const { scale, x, y } = this._view;
    const pl = (this.label || "").startsWith("Z");
    const zoomIn = pl ? "Powiększ" : "Zoom in";
    const zoomOut = pl ? "Pomniejsz" : "Zoom out";
    const { alone, described } = devicePictures(this.model, this.target);
    const labels = this._labels && Boolean(described);
    const listTitle = pl ? (labels ? "Ukryj opisy" : "Pokaż opisy") : labels ? "Hide labels" : "Show labels";
    const note = pl
      ? "Opisy poglądowe: powinny się zgadzać, ale niektóre elementy mogą się różnić i mogą się zdarzyć błędy."
      : "For guidance only: the descriptions should be right, but some details may differ and there may be mistakes.";
    return html`<div class="shade">
      <button class="close" aria-label=${this.label || ""} title=${this.label || ""} @click=${() => this._close()}>
        <ha-icon icon="mdi:close"></ha-icon>
      </button>
      <div class="stage" @wheel=${this._onWheel} @pointerdown=${this._onPointerDown} @pointermove=${this._onPointerMove}
        @pointerup=${this._onPointerUp} @pointercancel=${this._onPointerUp}>
        <!-- powiększamy rozmiar, nie samą klatkę, żeby rysunek został ostry -->
        <div class="picture ${labels ? "labels" : ""}"
          style="width:${scale * 100}%;height:${scale * 100}%;transform:translate(calc(-50% + ${x}px), calc(-50% + ${y}px))">
          <div class="layer alone"><img src=${alone} alt=${this.model || ""} draggable="false" @error=${deviceImageFailed} /></div>
          ${described
            ? html`<div class="layer described" aria-hidden=${labels ? "false" : "true"}>
                <img src=${described} alt="" draggable="false" @error=${deviceImageFailed} />
                <p>${note}</p>
              </div>`
            : ""}
        </div>
      </div>
      <div class="zoom">
        ${described
          ? html`<button aria-label=${listTitle} title=${listTitle} aria-pressed=${labels ? "true" : "false"} @click=${() => this._toggleLabels()}>
              <ha-icon icon="mdi:format-list-bulleted"></ha-icon>
            </button>`
          : ""}
        <button aria-label=${zoomIn} title=${zoomIn} ?disabled=${scale >= MAX_SCALE} @click=${() => this._move(BUTTON_STEP)}>
          +
        </button>
        <button aria-label=${zoomOut} title=${zoomOut} ?disabled=${scale <= MIN_SCALE} @click=${() => this._move(1 / BUTTON_STEP)}>
          −
        </button>
      </div>
    </div>`;
  }

  static get styles() {
    return css`
      .shade { position: fixed; inset: 0; z-index: 1600; box-sizing: border-box;
        background: color-mix(in srgb, var(--primary-color) 22%, var(--card-background-color, #fff));
        padding: calc(56px + env(safe-area-inset-top, 0px)) 16px calc(16px + env(safe-area-inset-bottom, 0px)); }
      .stage { position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none; user-select: none; cursor: grab; }
      .picture { position: absolute; left: 50%; top: 50%; pointer-events: none; }
      .layer { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
        transition: opacity 0.35s, transform 0.35s; }
      .layer img { flex: 1; width: 100%; min-height: 0; object-fit: contain; }
      .layer p { margin: 8px 64px 0; text-align: center; font-size: 12px; color: var(--primary-text-color); }
      .described { opacity: 0; transform: translateY(15%) scale(0.85); }
      .labels .described { opacity: 1; transform: none; }
      .labels .alone { opacity: 0; transform: scale(0.85); }
      .zoom button[aria-pressed="true"] { color: var(--primary-color); }
      button { border: none; background: transparent; color: var(--primary-text-color); font: inherit; cursor: pointer; }
      button:disabled { opacity: 0.4; cursor: default; }
      .close { position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: 8px; width: 40px; height: 40px; padding: 0; }
      /* te same przyciski co na mapie, dalej od brzegu, żeby było je widać na telefonie */
      .zoom { position: absolute; right: 28px; bottom: calc(48px + env(safe-area-inset-bottom, 0px)); display: flex;
        flex-direction: column; padding: 3px; border-radius: 999px; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
        background: color-mix(in srgb, var(--card-background-color, #fff) 82%, transparent); }
      .zoom button { width: 44px; height: 44px; padding: 0; border-radius: 50%; font-size: 20px; font-weight: 700; line-height: 44px; }
    `;
  }
}

if (!customElements.get("mesh-device-viewer")) {
  customElements.define("mesh-device-viewer", MeshDeviceViewer);
}
