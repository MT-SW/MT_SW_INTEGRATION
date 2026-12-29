# MT_SW_Radio_USB, based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill).
# Official multi-architecture Debian image of the meshtasticd radio daemon (GPL-3.0), 2.7.26.54e0d8d,
# with its radio profiles in /etc/meshtasticd/available.d. Nothing is compiled or installed here,
# so the local build on Home Assistant is just the image download.
FROM meshtastic/meshtasticd@sha256:23e92b1331a3a471eaef0c63cbca4365ca40b3111a9781cfdbe5a5114e5773d4

LABEL org.opencontainers.image.source="https://github.com/MT-SW/MT_SW_INTEGRATION" \
      org.opencontainers.image.description="MT_SW_Radio_USB: CH341 USB LoRa radios on Home Assistant OS"

COPY meshtasticd.yaml /etc/meshtasticd/config.yaml
COPY LICENSE NOTICE.md /usr/share/doc/mt_sw_radio_usb/
COPY --chmod=0755 run.sh /usr/local/bin/start-meshtasticd
WORKDIR /data
CMD ["/usr/local/bin/start-meshtasticd"]
