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
elif [[ "$firmware" == custom ]]; then
    node=/data/node-custom
    good=/data/prefs.good-custom
fi
device=$(option device)
device=${device:-auto}
log_level=$(option log_level)
log_level=${log_level:-info}
info() {
    if [[ "$log_level" != warn ]]; then echo "$@"; fi
}


# Own firmware uploaded in the integration: a .deb package or the program itself.
if [[ "$firmware" == custom ]]; then
    uploaded=/share/mt_sw_radio_usb/firmware
    own=/data/custom
    rm -rf "$own"
    mkdir -p "$own"
    daemon=("$own/meshtasticd")
    if [[ ! -s "$uploaded" ]]; then
        echo "No firmware file. Upload it when adding the radio in the integration."
    elif [[ "$(head -c 7 "$uploaded")" == '!<arch>' ]]; then
        if dpkg-deb -x "$uploaded" "$own" && [[ -f "$own/usr/bin/meshtasticd" ]]; then
            daemon=("$own/usr/bin/meshtasticd")
            chmod 0755 "${daemon[0]}"
            if [[ -d "$own/etc/meshtasticd/available.d" ]]; then profiles=$own/etc/meshtasticd/available.d; fi
        else
            echo "The firmware package has no radio program inside."
        fi
    else
        cp "$uploaded" "${daemon[0]}" && chmod 0755 "${daemon[0]}"
    fi
    # A newer program needs the libraries of the newer image.
    daemon=(env LD_LIBRARY_PATH=/opt/next/lib "${daemon[@]}")
fi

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

# The trial and own firmware work on their own copy of the node, so going back to stable loses nothing.
if [[ "$firmware" != stable && ! -e "$node" && -d /data/node ]]; then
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

# After a few failures wait for the user instead of looping forever.
count_failure() {
    attempt=$((attempt + 1))
    if [[ $attempt -ge 5 ]]; then
        blocked=true
        echo "Stopped trying after $attempt attempts. Change the settings in the Configuration tab, then restart the app (or plug the radio in again)."
    fi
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
            attempt=0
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
        count_failure
    fi
}

# Raw daemon lines are printed only when they start like a known hardware message:
# names, packets, positions and keys can appear in the others.
safe_line() {
    local text=$1
    case "$text" in
        "autoconf: Looking"* | "autoconf: Could not"* | "autoconf: Unable"* | "autoconf: Using"*) return 0 ;;
        "Also using "* | "Using "*" as config file" | "Unable to "*" as config file" | "*** Exception"*) return 0 ;;
        "Couldn't "* | "Cannot detach "* | "Failed to "* | "Could not "* | *": failed to submit"* | *": error: LIBUSB"* | *": Failed to "*) return 0 ;;
        "*** Blank MAC"* | "Cannot set both "* | "Initializing extra pins" | "Error setting pin "* | "Pin "*" is in use"*) return 0 ;;
        [Ss][Xx]12* | [Ll][Rr]11* | *"init result"* | *"init success"* | *"init failed"* | "No RadioLib"* | "No radio"*) return 0 ;;
        *LIBUSB_* | "terminate called"* | "  what():"* | "Segmentation fault"* | "Aborted"*) return 0 ;;
    esac
    return 1
}

# Removes long hex strings and addresses (serial numbers, node ids, MAC).
redact() {
    sed -E 's/([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/***/g; s/![0-9a-fA-F]{8}/***/g; s/[0-9A-Fa-f]{8,}/***/g' <<< "$1" | cut -c 1-200
}

daemon_events() {
    local line text level message last="" shown=0
    local prefix='^(DEBUG|INFO |WARN |ERROR|CRIT |TRACE)[^|]*\| [^ ]+ [0-9]+ (\[[A-Za-z0-9_]+\] )?(.*)$'
    while IFS= read -r line; do
        line=${line//$'\e['[0-9]m/}
        line=${line//$'\e['[0-9][0-9]m/}
        level=""
        text=$line
        if [[ "$line" =~ $prefix ]]; then
            level=${BASH_REMATCH[1]}
            text=${BASH_REMATCH[3]}
        fi
        message=""
        case "$text" in
            "autoconf: Unable to "* | "autoconf: Could not locate any devices"*)
                message="Radio not recognized. Choose your model in the Configuration tab of this app." ;;
            "Couldn't open LoRa USB device"* | "Failed to claim interface"*)
                message="The USB chip cannot be opened: something else holds it or access is blocked. Reconnect it, then reboot the computer." ;;
            *"init result -2"* | *"init failed: -2"*)
                message="Radio chip does not answer (-2). Wrong wiring or pins, or wrong chip type in the profile." ;;
            *"init result -707"* | *"init result -706"*)
                message="Radio chip clock error (-706/-707). The radio probably has no TCXO: use a custom profile without DIO3_TCXO_VOLTAGE." ;;
            *"Blank MAC Address not allowed"*)
                if [[ ! -s /data/mac ]]; then new_mac; fi
                message="A permanent address was created for this radio, restarting." ;;
            *"Can't write prefs!"*) message="Cannot save radio settings. Check free disk space." ;;
        esac
        if [[ $shown -lt 80 ]] && { safe_line "$text" || { [[ "$log_level" == debug && ( "$level" == ERROR || "$level" == "WARN " || "$level" == "CRIT " ) ]] &&
            ! grep -qiE 'name|msg|text|key|channel|lat|lon|pos|from|to=|node|owner' <<< "$text"; }; }; then
            echo "  daemon: $(redact "$text")"
            shown=$((shown + 1))
        fi
        if [[ -n "$message" && "$message" != "$last" ]]; then
            echo "$message"
            last=$message
        fi
    done
}

new_mac() {
    printf '02%s\n' "$(od -An -N5 -tx1 /dev/urandom | tr -d ' \n' | tr a-f A-F)" > /data/mac
}

# Without a serial number the daemon reads garbage instead of it, so the node address
# would be missing or change on every start: give such a radio a permanent one.
ensure_mac() {
    local entries serial=""
    read -r -a entries <<< "$found"
    [[ ${#entries[@]} == 1 && "${entries[0]}" == /* && ! -s /data/mac ]] || return 0
    read -r serial 2>/dev/null < "${entries[0]%:*}/serial" || true
    if [[ -z "$serial" ]]; then
        new_mac
        info "This radio has no serial number: using a permanent generated address."
    fi
}

# Everything needed to find a hardware problem from one pasted log. No serial numbers.
report_usb() {
    local path vendor product value driver node bus number count=0
    echo "USB devices:"
    for path in /sys/bus/usb/devices/*; do
        [[ -r "$path/idVendor" ]] || continue
        read -r vendor < "$path/idVendor" || continue
        read -r product < "$path/idProduct" || continue
        [[ "$vendor" != 1d6b ]] || continue
        count=$((count + 1))
        local serial="no" name="no"
        value=""; read -r value 2>/dev/null < "$path/serial" || true
        [[ -z "$value" ]] || serial="yes (${#value} characters)"
        value=""; read -r value 2>/dev/null < "$path/product" || true
        [[ -z "$value" ]] || name="yes (${#value} characters)"
        driver=none
        if [[ -e "$path/${path##*/}:1.0/driver" ]]; then driver=$(basename "$(readlink -f "$path/${path##*/}:1.0/driver")"); fi
        bus=0; number=0
        read -r bus 2>/dev/null < "$path/busnum" || true
        read -r number 2>/dev/null < "$path/devnum" || true
        printf -v node '/dev/bus/usb/%03d/%03d' "$((10#$bus))" "$((10#$number))"
        value="missing"
        if [[ -e "$node" ]]; then
            value="no access"
            if { : <> "$node"; } 2>/dev/null; then value="read and write"; fi
        fi
        echo "  $vendor:$product, serial number: $serial, name: $name, kernel driver: $driver, device file: $value"
        if [[ "$vendor:$product" == 1a86:7523 || "$vendor:$product" == 1a86:5523 ]]; then
            echo "  This CH340/CH341 is in serial port mode, not SPI (1a86:5512)."
        fi
    done
    [[ $count -gt 0 ]] || echo "  none"
}

report_profile() {
    local file=/data/config.d/10-radio.yaml
    echo "Radio profile ($device):"
    sed -E '/^[[:space:]]*(#|$)/d; /^Meta:/,/^Lora:/{/^Lora:/!d;}; s/(USB_Serialnum:).*/\1 ***/' "$file" | head -n 40 | sed 's/^/  /'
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
echo "App version: ${ADDON_VERSION:-unknown}, processor: $(uname -m), system kernel: $(uname -r), log level: $log_level."
last=initial
retry_at=0
blocked=false
attempt=0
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
        report_usb
        attempt=0
    fi
    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
        code=0
        wait "$pid" || code=$?
        pid=""
        sleep 1
        delay=$(((attempt + 1) * 15))
        retry_at=$((SECONDS + delay))
        echo "Radio daemon stopped with exit code $code (attempt $((attempt + 1)) of 5)."
        count_failure
    fi
    if [[ -n "$found" && -z "$pid" && "$blocked" == false && $SECONDS -ge $retry_at ]]; then
        if ! check_radio; then
            blocked=true
        elif write_config; then
            check_prefs || true
            ensure_mac
            write_config
            if [[ $attempt == 0 ]]; then report_profile; fi
            info "Starting the radio daemon on TCP port 4403."
            stdbuf -oL -eL "${daemon[@]}" --config="$config" --fsdir="$node" \
                > >(daemon_events) 2>&1 &
            pid=$!
            ready=false
            listening_at=$SECONDS
            active_at=$SECONDS
            last_switches=""
        else
            retry_at=$((SECONDS + 15))
            count_failure
        fi
    fi
    if [[ -n "$pid" ]]; then watch_node; fi
    sleep 3 &
    wait $! || true
done
