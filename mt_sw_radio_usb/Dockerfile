# MT_SW_Radio_USB, based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill).
# Multi-architecture Debian beta of the meshtasticd radio daemon (GPL-3.0), 2.7.26.54e0d8d.
FROM meshtastic/meshtasticd@sha256:23e92b1331a3a471eaef0c63cbca4365ca40b3111a9781cfdbe5a5114e5773d4 AS base

FROM base AS probe
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev linux-libc-dev
COPY tadpole-product.c /tmp/
RUN gcc -Os -Wall -Wextra -Werror -o /tadpole-product /tmp/tadpole-product.c

# Use Debian's signed source indexes to match the firmware's library versions.
# The original Ulfius links against Debian's older GnuTLS variant of libcurl.
# Wolfi's protoc uses optional ARM instructions unavailable on Raspberry Pi 4.
# Keep the decoder and both libraries from the same Debian build.
FROM probe AS sources
WORKDIR /src
RUN sed -i 's/^Types: deb$/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources && \
    apt-get update && \
    apt-get install -y --no-install-recommends dpkg-dev libgpiod3 libi2c0 protobuf-compiler && \
    apt-get source orcania yder ulfius && \
    mkdir -p /radio/usr/lib /radio/usr/share/doc /radio/var/lib/dpkg/status.d && \
    cp -a /usr/lib/*/libgpiod.so.3* /usr/lib/*/libi2c.so.0* /radio/usr/lib/ && \
    install -D /usr/bin/protoc /radio/usr/bin/protoc && \
    cp -a /usr/lib/*/libprotobuf.so.32* /usr/lib/*/libprotoc.so.32* /radio/usr/lib/ && \
    for pkg in libgpiod3 libi2c0 protobuf-compiler libprotobuf32t64 libprotoc32t64; do \
        dpkg-query -s "$pkg" > "/radio/var/lib/dpkg/status.d/$pkg" && \
        cp -a "/usr/share/doc/$pkg" /radio/usr/share/doc/ || exit 1; \
    done

FROM cgr.dev/chainguard/wolfi-base@sha256:08fde33c72c0d405d41a7176291e445d12572ce9adc8fe494aa0be6e92f826a5 AS wolfi
FROM wolfi AS libraries
RUN apk upgrade --no-cache && apk add --no-cache build-base cmake curl-dev gnutls-dev jansson-dev libmicrohttpd-dev pkgconf zlib-dev
COPY --from=sources /src/ /src/
WORKDIR /src
# The older Orcania source predates const-qualified string returns in glibc.
# Preserve its warnings while compiling only these three shared libraries.
RUN set -eu; for pkg in orcania yder ulfius; do \
        cd /src/"$pkg"-*/; \
        flags=""; \
        if [ "$pkg" = orcania ]; then flags=-Wno-error=discarded-qualifiers; fi; \
        cmake -S . -B build -DCMAKE_INSTALL_PREFIX=/usr -DCMAKE_INSTALL_LIBDIR=lib \
            -DCMAKE_C_FLAGS="$flags" -DCMAKE_BUILD_TYPE=Release \
            -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DWITH_JOURNALD=OFF; \
        cmake --build build -j2; \
        cmake --install build; \
        install -D debian/copyright "/radio/usr/share/doc/$pkg/copyright"; \
        head -1 debian/changelog > "/radio/usr/share/doc/$pkg/version"; \
    done
RUN mkdir -p /radio/usr/lib && cp -a /usr/lib/liborcania.so.* /usr/lib/libyder.so.* /usr/lib/libulfius.so.* /radio/usr/lib/

FROM wolfi
# Keep the patched glibc build and use curl without LDAP, Kerberos or SQLite.
RUN apk upgrade --no-cache && apk add --no-cache \
    'glibc>=2.44-r38' 'libcurl-minimal>=8.24.0-r0' curl bash coreutils findutils gawk grep jq setpriv \
    gnutls jansson libcrypto3 libmicrohttpd libsdl2 libstdc++ libusb libuv yaml-cpp zlib

LABEL org.opencontainers.image.source="https://github.com/MT-SW/MT_SW_INTEGRATION" \
      org.opencontainers.image.description="MT_SW_Radio_USB: MeshTadpole USB radio on Home Assistant OS"

COPY --from=sources /radio/ /
COPY --from=libraries /radio/ /
COPY --from=base /usr/bin/meshtasticd /usr/bin/
# Keep the common license texts for Debian packages and the LGPLv3 runtime libraries.
COPY --from=base /usr/share/common-licenses/Apache-2.0 /usr/share/common-licenses/CC0-1.0 /usr/share/common-licenses/GPL-2 /usr/share/common-licenses/GPL-3 /usr/share/common-licenses/LGPL-2.1 /usr/share/common-licenses/LGPL-3 /usr/share/common-licenses/
RUN mkdir -p /usr/share/doc/meshtasticd && ln -s ../../common-licenses/GPL-3 /usr/share/doc/meshtasticd/LICENSE
COPY --from=base /etc/meshtasticd/ /etc/meshtasticd/
COPY meshtasticd.yaml /etc/meshtasticd/config.yaml
COPY --from=probe /tadpole-product /usr/local/bin/
COPY run.sh /usr/local/bin/start-meshtasticd
COPY LICENSE NOTICE.md /usr/share/doc/mt_sw_radio_usb/
# Exercise the decoder on the installation CPU before Supervisor replaces the app.
RUN command -v setpriv && command -v stdbuf && \
    printf '\022\002\010\001\100\030' | protoc --decode_raw >/dev/null && \
    test "$(LD_BIND_NOW=1 meshtasticd --version)" = "2.7.26.54e0d8d" && \
    test -s /etc/meshtasticd/available.d/lora-usb-meshtoad-e22.yaml && \
    test -s /etc/meshtasticd/available.d/lora-usb-meshstick-1262.yaml && \
    chmod 0755 /usr/local/bin/start-meshtasticd
WORKDIR /data
# Override the inherited HEALTHCHECK NONE. Supervisor waits for a healthy
# event even while the monitor is waiting for a USB stick.
HEALTHCHECK --start-period=15s --interval=30s --timeout=3s \
    CMD find /dev/shm/tadpole-monitor -mmin -1 -print | grep -q .
CMD ["/usr/local/bin/start-meshtasticd"]
