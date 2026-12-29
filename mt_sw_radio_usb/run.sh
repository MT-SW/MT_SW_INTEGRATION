#!/bin/bash
# Based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill). Changes: MT_SW.
set -euo pipefail
umask 077
# Only the discovery announcement uses the credential; the daemon must not inherit it.
supervisor_token=${SUPERVISOR_TOKEN:-}
unset SUPERVISOR_TOKEN HASSIO_TOKEN

custom=/config/radio.yaml

option() {
    sed -n "s/.*\"$1\" *: *\"\\([a-z0-9_]*\\)\".*/\\1/p" /data/options.json 2>/dev/null | head -n 1
}
firmware=$(option firmware)
firmware=${firmware:-stable}
profiles=/etc/meshtasticd/available.d
daemon=(meshtasticd)
node=/data/node
good=/data/prefs.good
if [[ "$firmware" == alpha ]]; then
    profiles=/opt/next/available.d
    daemon=(env LD_LIBRARY_PATH=/opt/next/lib /opt/next/meshtasticd)
    node=/data/node-alpha
    good=/data/prefs.good-alpha
fi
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

# The trial firmware works on its own copy of the node, so going back to stable loses nothing.
if [[ "$firmware" == alpha && ! -e "$node" && -d /data/node ]]; then
    cp -a /data/node "$node.tmp" && mv "$node.tmp" "$node"
fi
mkdir -p "$node" /data/config.d
rm -f /data/config.d/*.yaml
# Automatic detection must read the profiles of the chosen firmware.
config=/data/config.yaml
sed "s|AvailableDirectory: .*|AvailableDirectory: $profiles/|" /etc/meshtasticd/config.yaml > "$config"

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
        printf 'General:\n  AvailableDirectory: %s/\n  MACAddress: %s\n' "$profiles" "$(< /data/mac)" > /data/config.d/20-mac.yaml
    fi
}

# CH341 in SPI mode (1a86:5512). A custom profile may also describe another adapter.
find_radio() {
    local path vendor product number
    found=""
    for path in /sys/bus/usb/devices/*; do
        [[ -r "$path/idVendor" ]] || continue
        read -r vendor < "$path/idVendor" || continue
        [[ "$vendor" == 1a86 ]] || continue
        read -r product < "$path/idProduct" || continue
        [[ "$product" == 5512 ]] || continue
        read -r number < "$path/devnum" || continue
        found+="$path:$number "
    done
    if [[ -z "$found" && "$device" == custom ]]; then
        found=custom
    fi
}

# Hash of the only attached radio; empty when it cannot be told apart (no serial number).
radio_identity() {
    local entries path serial="" name=""
    read -r -a entries <<< "$found"
    [[ ${#entries[@]} == 1 && "${entries[0]}" == /* ]] || return 0
    path=${entries[0]%:*}
    read -r serial 2>/dev/null < "$path/serial" || true
    read -r name 2>/dev/null < "$path/product" || true
    # The model name alone is shared by all sticks and may be unreadable: never block on it.
    [[ -n "$serial" ]] || return 0
    printf '%s\0%s' "$name" "$serial" | sha256sum | cut -d ' ' -f 1
}

# Another radio takes over the saved node only after one restart of the app.
check_radio() {
    local entries
    read -r -a entries <<< "$found"
    if [[ ${#entries[@]} -gt 1 ]]; then
        echo "Several USB radios found. Keep only one plugged in."
    fi
    radio_id=$(radio_identity) || radio_id=""
    if [[ -z "$radio_id" ]]; then
        info "This radio cannot be told apart from others. Continuing without that check."
        return 0
    fi
    [[ -s /data/radio.id && "$(< /data/radio.id)" != "$radio_id" ]] || return 0
    if [[ "$pending_at_start" == "$radio_id" ]]; then
        echo "The new USB radio is accepted. It takes over the saved node settings."
        printf '%s\n' "$radio_id" > /data/radio.id
        rm -f /data/radio.pending-id
        return 0
    fi
    printf '%s\n' "$radio_id" > /data/radio.pending-id
    echo "Different USB radio detected, not started. Plug in the previous one, or restart this app to use the new one."
    return 1
}

# Protobuf wire format check of a saved file: catches empty and cut off files.
valid_proto() {
    [[ -s "$1" ]] || return 1
    od -An -v -tu1 "$1" | awk '
        { for (i = 1; i <= NF; i++) b[++n] = $i }
        function varint(    value, factor, byte) {
            value = 0; factor = 1
            do {
                if (p > n) exit 1
                byte = b[p++]
                value += (byte % 128) * factor
                factor *= 128
            } while (byte >= 128)
            return value
        }
        END {
            if (!n) exit 1
            p = 1
            while (p <= n) {
                tag = varint(); type = tag % 8
                if (tag < 8) exit 1
                if (type == 0) varint()
                else if (type == 1) p += 8
                else if (type == 2) { size = varint(); p += size }
                else if (type == 5) p += 4
                else exit 1
            }
            exit p != n + 1
        }'
}

# The daemon resets unreadable settings to defaults, so put the last good copy back first.
# Missing files are left alone: that is a new node or an intended reset.
check_prefs() {
    local name file
    for name in device channels config module; do
        file=$node/prefs/$name.proto
        [[ -e "$file" ]] || continue
        valid_proto "$file" && continue
        if valid_proto "$good/$name.proto"; then
            cp -f "$file" "$good/$name.damaged"
            cp -f "$good/$name.proto" "$file"
            echo "Saved settings ($name) were damaged. Restored the last good copy."
        else
            echo "Saved settings ($name) look damaged and there is no copy. Continuing; they may return to defaults."
        fi
    done
}

keep_prefs() {
    local file copy
    mkdir -p $good
    for file in $node/prefs/{device,channels,config,module}.proto; do
        [[ -e "$file" ]] || continue
        copy=$good/${file##*/}
        if [[ ! -e "$copy" || "$file" -nt "$copy" ]] && valid_proto "$file"; then
            cp -f "$file" "$copy.tmp" && mv -f "$copy.tmp" "$copy"
        fi
    done
}

# Kernel listener table: a TCP probe could drop the current client (4403 = 0x1133, LISTEN = 0x0A).
listening() {
    awk '$2 ~ /:1133$/ && $4 == "0A" { found = 1 } END { exit !found }' /proc/net/tcp* 2>/dev/null
}

# Offers a manually installed app to Home Assistant. Failure only means adding it by hand.
announce() {
    [[ -n "$supervisor_token" ]] || return 0
    local body='{"service":"meshtastic","config":{"port":4403}}' status=""
    if { exec 3<>/dev/tcp/supervisor/80; } 2>/dev/null; then
        printf 'POST /discovery HTTP/1.0\r\nHost: supervisor\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\nContent-Length: %s\r\n\r\n%s' \
            "$supervisor_token" "${#body}" "$body" >&3 || true
        read -r -t 5 status <&3 || true
        exec 3>&-
    fi
    [[ "$status" == *" 200"* ]] || info "Could not announce the radio to Home Assistant. Add it in the integration instead."
}

# Restarts a daemon that stopped listening or stopped running.
watch_node() {
    local switches limit=90
    switches=$(awk '/^State:/ && $2 ~ /^[TtZX]$/ { print "stopped"; exit }
        /^voluntary_ctxt_switches:/ { print $2 }' "/proc/$pid/status" 2>/dev/null) || switches=""
    if [[ "$switches" != stopped && ( -z "$switches" || "$switches" != "$last_switches" ) ]]; then
        last_switches=$switches
        active_at=$SECONDS
    fi
    if listening; then
        listening_at=$SECONDS
        if [[ "$ready" == false ]]; then
            ready=true
            info "Radio listening on TCP port 4403."
            if [[ -n "$radio_id" && ! -s /data/radio.id ]]; then
                printf '%s\n' "$radio_id" > /data/radio.id
            fi
            announce
        fi
        keep_prefs || true
    fi
    # The first start gets more time (slow computers, new node).
    if [[ "$ready" == false ]]; then limit=180; fi
    if (( SECONDS - listening_at >= limit || SECONDS - active_at >= limit )); then
        echo "Radio daemon is not responding. Restarting it."
        stop_node
        retry_at=$((SECONDS + 10))
    fi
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

info "MT_SW_Radio_USB. Selected radio: $device, firmware: $firmware."
if ! version=$("${daemon[@]}" --version 2>/dev/null); then
    echo "The selected firmware cannot start on this computer. Choose stable in the Configuration tab."
    version=unknown
fi
info "Radio firmware version: $version."
last=initial
retry_at=0
blocked=false
radio_id=""
ready=false
# A rejected radio that is still there at the next app start is the intended new one.
pending_at_start=""
read -r pending_at_start 2>/dev/null < /data/radio.pending-id || true
while true; do
    find_radio
    if [[ "$found" != "$last" ]]; then
        stop_node
        last=$found
        retry_at=0
        blocked=false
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
    if [[ -n "$found" && -z "$pid" && "$blocked" == false && $SECONDS -ge $retry_at ]]; then
        if ! check_radio; then
            blocked=true
        elif write_config; then
            check_prefs || true
            info "Starting the radio daemon on TCP port 4403."
            stdbuf -oL -eL "${daemon[@]}" --config="$config" --fsdir="$node" \
                > >(daemon_events) 2>&1 &
            pid=$!
            ready=false
            listening_at=$SECONDS
            active_at=$SECONDS
            last_switches=""
        else
            retry_at=$((SECONDS + 60))
        fi
    fi
    if [[ -n "$pid" ]]; then watch_node; fi
    sleep 3 &
    wait $! || true
done
