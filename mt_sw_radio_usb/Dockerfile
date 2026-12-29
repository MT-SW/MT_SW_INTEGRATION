# MT_SW_Radio_USB, based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill).
# Official multi-architecture Debian image of the meshtasticd radio daemon (GPL-3.0), 2.7.26.54e0d8d,
# with its radio profiles in /etc/meshtasticd/available.d. Nothing is compiled or installed here,
# so the local build on Home Assistant is just the image download.
# Trial firmware: official 2.8.4.518d1da alpha image (GPL-3.0). Both are Debian trixie, so the
# system C library is shared; its other libraries are kept apart in /opt/next/lib.
FROM meshtastic/meshtasticd@sha256:4c6f6ec3733f0e5a33aff8eb657be34ddb3ff434024d34b867122a6f8a0de353 AS next
RUN set -eu; mkdir -p /next/lib; cp /usr/bin/meshtasticd /next/; cp -r /etc/meshtasticd/available.d /next/; \
    ldd /usr/bin/meshtasticd | awk '$2 == "=>" && $3 ~ /^\// { print $1, $3 }' | while read -r name path; do \
        case "$name" in libc.so.*|libm.so.*|libdl.so.*|libpthread.so.*|librt.so.*|ld-linux*) ;; \
        *) cp -L "$path" "/next/lib/$name" ;; esac; \
    done

FROM meshtastic/meshtasticd@sha256:23e92b1331a3a471eaef0c63cbca4365ca40b3111a9781cfdbe5a5114e5773d4
COPY --from=next /next/ /opt/next/

LABEL org.opencontainers.image.source="https://github.com/MT-SW/MT_SW_INTEGRATION" \
      org.opencontainers.image.description="MT_SW_Radio_USB: CH341 USB LoRa radios on Home Assistant OS"

COPY meshtasticd.yaml /etc/meshtasticd/config.yaml
COPY LICENSE NOTICE.md /usr/share/doc/mt_sw_radio_usb/
COPY --chmod=0755 run.sh /usr/local/bin/start-meshtasticd
ARG BUILD_VERSION
ENV ADDON_VERSION=$BUILD_VERSION
# The base image sets HEALTHCHECK NONE, and Supervisor then keeps the app "starting" forever
# (any healthcheck entry counts, and it waits for a health result). Report healthy; the
# integration checks the radio port itself.
HEALTHCHECK --interval=10s --timeout=5s CMD exit 0
WORKDIR /data
CMD ["/usr/local/bin/start-meshtasticd"]
