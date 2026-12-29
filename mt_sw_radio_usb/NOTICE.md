# MT_SW_Radio_USB

Based on [bruschill/ha-meshtasticd](https://github.com/bruschill/ha-meshtasticd) 1.0.0 (commit 1a7374d), Copyright (c) 2026 bruschill, [MIT license](LICENSE). Changes by MT_SW: name, icon, texts and log messages.

The other components keep their own licenses. Home Assistant builds this app on your host; the [Dockerfile](Dockerfile) downloads:

- [Meshtastic® firmware](https://github.com/meshtastic/firmware/tree/54e0d8d0ab2ff56b3a9ce967e53f79e49af560fb): meshtasticd 2.7.26.54e0d8d and the radio profiles, GPL-3.0-or-later (`/usr/share/doc/meshtasticd/LICENSE` inside the app).
- [Debian](https://sources.debian.org/): libgpiod, i2c-tools, protobuf, and Orcania, Yder and Ulfius built from Debian sources (`/usr/share/doc/<package>/copyright`, `/usr/share/common-licenses/`).
- [Wolfi](https://github.com/wolfi-dev/os): the runtime (`/lib/apk/db/installed`, `/var/lib/db/sbom/`).

This independent project has no affiliation with Meshtastic LLC or the Open Home Foundation. Meshtastic® is a registered trademark of Meshtastic LLC.
