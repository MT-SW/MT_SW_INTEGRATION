#!/bin/bash
# Based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill). Changes: MT_SW.
set -euo pipefail
umask 077
# The daemon does not need the Supervisor credential.
unset SUPERVISOR_TOKEN HASSIO_TOKEN

profiles=/etc/meshtasticd/available.d
custom=/config/radio.yaml

option() {
    sed -n "s/.*\"$1\" *: *\"\\([a-z0-9_]*\\)\".*/\\1/p" /data/options.json 2>/dev/null | head -n 1
}
device=$(option device)
device=${device:-auto}
log_level=$(option log_level)
log_level=${log_level:-info}
info() {
    if [[ "$log_level" != warn ]]; then echo "$@"; fi
}

case "$device" in
    auto) profile="" ;;
    meshstick) profile=$profiles/lora-usb-meshstick-1262.yaml ;;
    # MeshTadpole uses the same wiring as MeshToad.
    meshtoad | meshtadpole) profile=$profiles/lora-usb-meshtoad-e22.yaml ;;
    umesh_1262) profile=$profiles/lora-usb-umesh-1262-30dbm.yaml ;;
    umesh_1268) profile=$profiles/lora-usb-umesh-1268-30dbm.yaml ;;
    pinedio) profile=$profiles/lora-pinedio-usb-sx1262.yaml ;;
    piggystick) profile=$profiles/lora-piggystick-lr1121.yaml ;;
    custom) profile=$custom ;;
    *) profile="" device=auto ;;
esac

mkdir -p /data/node /data/config.d
rm -f /data/config.d/*.yaml

# Writes the daemon configuration for the chosen radio.
write_config() {
    if [[ "$device" == auto ]]; then
        printf 'Lora:\n  Module: auto\n' > /data/config.d/10-radio.yaml
    elif [[ -r "$profile" ]]; then
        cp "$profile" /data/config.d/10-radio.yaml
    else
        if [[ "$device" == custom ]]; then
            echo "Custom profile selected but radio.yaml is missing in this app's configuration folder."
        else
            echo "This radio profile is not included in the daemon image."
        fi
        return 1
    fi
    # Only for radios without a serial number (no MAC can be derived from them).
    if [[ -s /data/mac ]]; then
        printf 'General:\n  MACAddress: %s\n' "$(< /data/mac)" > /data/config.d/20-mac.yaml
    fi
}

# CH341 in SPI mode (1a86:5512). A custom profile may describe another adapter.
find_radio() {
    local path vendor product number
    found=""
    if [[ "$device" == custom ]]; then
        found=custom
        return
    fi
    for path in /sys/bus/usb/devices/*; do
        [[ -r "$path/idVendor" ]] || continue
        read -r vendor < "$path/idVendor" || continue
        [[ "$vendor" == 1a86 ]] || continue
        read -r product < "$path/idProduct" || continue
        [[ "$product" == 5512 ]] || continue
        read -r number < "$path/devnum" || continue
        found+="$path:$number "
    done
}

# Never print raw daemon lines: names, packets and keys can appear in them.
daemon_events() {
    local line last=""
    while IFS= read -r line; do
        local message=""
        case "$line" in
            "autoconf: Using "*".yaml"*) message="Radio recognized automatically." ;;
            "autoconf: Unable to "* | "autoconf: Could not locate any devices"*)
                message="Radio not recognized. Choose your model in the Configuration tab of this app." ;;
            *"Could not initialize CH341"*) message="Cannot open the USB radio. Check the connection and reconnect it." ;;
            *"LIBUSB_TRANSFER_STALL"*) message="USB transfer stalled. Reconnect the radio." ;;
            *"Blank MAC Address not allowed"*)
                if [[ ! -s /data/mac ]]; then
                    printf '02%s\n' "$(od -An -N5 -tx1 /dev/urandom | tr -d ' \n' | tr a-f A-F)" > /data/mac
                fi
                message="This radio has no serial number. A permanent address was created, restarting." ;;
            *"init success, code 0"* | *"init result 0"*) message="LoRa chip started." ;;
            *"init failed"* | *"No radio "*) message="LoRa chip did not start. Check the chosen model and the antenna." ;;
            *"Can't write prefs!"*) message="Cannot save radio settings. Check free disk space." ;;
        esac
        if [[ -n "$message" && "$message" != "$last" ]]; then
            echo "$message"
            last=$message
        fi
    done
}

pid=""
stop_node() {
    [[ -n "$pid" ]] || return 0
    kill -TERM "$pid" 2>/dev/null || true
    for _ in {1..20}; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
    done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=""
}
trap 'stop_node; exit 0' TERM INT

info "MT_SW_Radio_USB. Selected radio: $device."
last=initial
retry_at=0
while true; do
    find_radio
    if [[ "$found" != "$last" ]]; then
        stop_node
        last=$found
        retry_at=0
        if [[ -z "$found" ]]; then
            info "No USB radio found. Plug it in (antenna attached first). Waiting."
        elif [[ "$device" != custom ]]; then
            info "USB radio detected."
        fi
    fi
    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
        wait "$pid" || true
        pid=""
        retry_at=$((SECONDS + 15))
        echo "Radio daemon stopped. Retrying in 15 seconds."
    fi
    if [[ -n "$found" && -z "$pid" && $SECONDS -ge $retry_at ]]; then
        if write_config; then
            info "Starting the radio daemon on TCP port 4403."
            stdbuf -oL -eL meshtasticd --config=/etc/meshtasticd/config.yaml --fsdir=/data/node \
                > >(daemon_events) 2>&1 &
            pid=$!
        else
            retry_at=$((SECONDS + 60))
        fi
    fi
    sleep 3 &
    wait $! || true
done
