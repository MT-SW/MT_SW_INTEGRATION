# MT_SW_Radio_USB

Based on [bruschill/ha-meshtasticd](https://github.com/bruschill/ha-meshtasticd) 1.0.0 (commit 1a7374d), Copyright (c) 2026 bruschill, [MIT license](LICENSE). Changes by MT_SW: name, icon, texts, a simpler image and start script with a choice of radio model.

The other components keep their own licenses. Home Assistant downloads two official `meshtastic/meshtasticd` Debian images on your host (see the [Dockerfile](Dockerfile)):

- [Meshtastic® firmware](https://github.com/meshtastic/firmware/tree/54e0d8d0ab2ff56b3a9ce967e53f79e49af560fb): meshtasticd 2.7.26.54e0d8d and the radio profiles (`/etc/meshtasticd/available.d`), GPL-3.0-or-later.
- [Meshtastic® firmware 2.8.4.518d1da](https://github.com/meshtastic/firmware/tree/518d1da) (trial version, `/opt/next`): the daemon, its profiles and the Debian libraries it needs, same licenses.
- [Debian](https://sources.debian.org/) libraries of that image (`/usr/share/doc/<package>/copyright`, `/usr/share/common-licenses/`).

This independent project has no affiliation with Meshtastic LLC or the Open Home Foundation. Meshtastic® is a registered trademark of Meshtastic LLC.
