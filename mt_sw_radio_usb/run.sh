#!/bin/bash
# Based on bruschill/ha-meshtasticd (MIT, Copyright (c) 2026 bruschill). Changes: MT_SW.
set -euo pipefail
umask 077

# Only the monitor needs this credential. Do not pass it to the daemon.
supervisor_token=${SUPERVISOR_TOKEN:-}
unset SUPERVISOR_TOKEN HASSIO_TOKEN

mkdir -p /data/node
cd /data/node
log_level=info
if [[ -r /data/options.json ]]; then
    case "$(jq -r '.log_level // "info"' /data/options.json 2>/dev/null)" in
        warn) log_level=warn ;;
        debug) log_level=debug ;;
        info) ;;
        *) echo "Invalid log level. Using info." ;;
    esac
fi
info() {
    if [[ "$log_level" != warn ]]; then echo "$@"; fi
}
debug() {
    if [[ "$log_level" == debug ]]; then echo "$@"; fi
}

# The app needs no extra Linux capabilities. Some runtimes already remove
# SETPCAP and prevent further changes to the bounding set.
restrict=(setpriv --no-new-privs)
if setpriv --bounding-set=-all true 2>/dev/null; then
    restrict+=(--bounding-set=-all)
    debug "Dropping the daemon's Linux capabilities."
else
    debug "Runtime controls the capability limit. Blocking privilege gains."
fi
ulimit -c 0
version=$("${restrict[@]}" meshtasticd --version 2>/dev/null)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9a-f]+$ ]] || exit 1
info "MT_SW_Radio_USB monitor. Radio daemon version $version."
supervisor_socket=/run/supervisor/api/supervisor.sock
if [[ -S "$supervisor_socket" ]]; then
    supervisor_token=""
    debug "Using the Supervisor API socket."
elif [[ -z "$supervisor_token" ]]; then
    info "Supervisor discovery unavailable. Manual TCP setup is available."
fi
usb_root=${USB_SYSFS:-/sys/bus/usb/devices}
if [[ ! -d "$usb_root" ]]; then
    echo "USB inventory unavailable. Check the app's USB access." >&2
    exit 1
fi

# Match the CH341 SPI bridge used by the daemon. The daemon reads the
# product string and chooses the actual radio profile. A new device number
# also catches a fast disconnect/reconnect in the same physical port.
scan_usb() {
    local path vendor product number
    found=""
    for path in "$usb_root"/*; do
        [[ -r "$path/idVendor" ]] || continue
        read -r vendor < "$path/idVendor" || continue
        [[ "$vendor" == 1a86 ]] || continue
        read -r product < "$path/idProduct" || continue
        [[ "$product" == 5512 ]] || continue
        read -r number < "$path/devnum" || continue
        if [[ -n "$found" ]]; then
            found=multiple
            return
        fi
        found="$path:$number"
    done
}

# A TCP probe can disconnect the radio's current client. Check the kernel
# listener table instead (4403 = 0x1133, LISTEN = 0x0A).
gateway_ready() {
    # Exit 1 means a successful scan found no listener. A read error is inconclusive.
    awk '$2 ~ /:1133$/ && $4 == "0A" { ready=1 } END { exit !ready }' /proc/net/tcp* 2>/dev/null
}

announce_gateway() {
    # Keep the token out of process arguments and bypass HTTP proxies.
    local response header=""
    local -a auth
    if [[ -S "$supervisor_socket" ]]; then
        auth=(--unix-socket "$supervisor_socket")
    elif [[ -n "$supervisor_token" ]]; then
        auth=(--header @-)
        header="Authorization: Bearer $supervisor_token"
    else
        return 1
    fi
    response=$(curl --disable --silent --show-error --max-time 3 --noproxy '*' \
        --write-out '\n%{http_code}' --max-filesize 16384 \
        "${auth[@]}" --header 'Content-Type: application/json' \
        --data '{"service":"meshtastic","config":{"port":4403}}' \
        http://supervisor/discovery <<< "$header") || return 1
    [[ "${response##*$'\n'}" == 2?? ]] || return 1
    # Supervisor returns one object with the discovery UUID in hexadecimal.
    jq -se 'length == 1 and (.[0] | .result == "ok" and
        (.data.uuid | test("^[0-9a-fA-F]{32}\\z")))' \
        <<< "${response%$'\n'*}" >/dev/null 2>&1
}

# Never print a raw firmware line. Device names, packet contents and keys
# can appear even in normal startup messages.
daemon_events() {
    local line stalled=false
    while IFS= read -r line; do
        case "$line" in
            "autoconf: Using lora-"*meshstick-1262.yaml*) info "Loaded MeshStick 1262 profile." ;;
            "autoconf: Using lora-usb-meshtoad-e22.yaml"*) info "Loaded MeshToad E22 profile." ;;
            "autoconf: Unable to find config for"*|"autoconf: Unable to use "*)
                echo "USB radio profile unavailable. Check the model and factory programming." ;;
            "autoconf: Could not locate any devices"*|"Could not initialize CH341"*)
                echo "Cannot open the CH341 bridge. Check USB access and disconnect other adapters." ;;
            *"LIBUSB_TRANSFER_STALL"*)
                if [[ "$stalled" == false ]]; then
                    echo "USB transfer stalled. Check the connection and USB passthrough, then reconnect the radio."
                    stalled=true
                fi ;;
            *"Blank MAC Address not allowed"*) echo "Invalid radio identity. Check factory programming." ;;
            *"Can't write prefs!"*) echo "Cannot save radio settings. Check storage space and permissions." ;;
        esac
    done
}

# meshtasticd 2.7.26 resets unreadable preferences to defaults. Check the
# wire format and required top-level fields before it can rewrite the files.
valid_prefs() {
    local file="prefs/$1.proto"
    [[ -f "$file" && -s "$file" && ! -L "$file" ]] || return 1
    if ! protoc --decode_raw < "$file" 2>/dev/null | awk -v version="$2:" -v field="$3" '
        $1 == version && $2 == 24 && /^[0-9]/ { current=1 }
        $1 == field && /^[0-9]/ { present=1 }
        END { exit !(current && present) }'; then
        # An unavailable or crashed decoder says nothing about the saved files.
        if (( PIPESTATUS[0] >= 126 || PIPESTATUS[1] >= 126 )); then
            prefs_error="Settings checker failed. Startup paused. Keep the app data and check for an update."
        fi
        return 1
    fi
}

check_prefs() {
    [[ ! -L prefs ]] || return 1
    if [[ -e /data/radio.sha256 || -e /data/config.saved || -e /data/module.saved || -e prefs ]]; then
        valid_prefs device 8 2 && valid_prefs channels 2 1 || return 1
    fi
    # A factory-new node may have no saved radio config until the first edit.
    if [[ -e prefs/config.proto || -e /data/config.saved ]]; then
        valid_prefs config 8 6 || return 1
    fi
    if [[ -e prefs/module.proto || -e /data/module.saved ]]; then
        valid_prefs module 8 1 || return 1
    fi
}

read_product() {
    local bus number device
    if read -r product 2>/dev/null < "$1/product" && [[ -n "$product" ]]; then
        return 0
    fi
    # Some MeshTadpoles return a nonstandard USB string. Read only the
    # exact CH341 scanned above, never the first bridge on the bus.
    read -r bus 2>/dev/null < "$1/busnum" || return 2
    read -r number 2>/dev/null < "$1/devnum" || return 2
    [[ "$bus" =~ ^[0-9]{1,3}$ && "$number" =~ ^[0-9]{1,3}$ && "$1:$number" == "$found" ]] || return 1
    printf -v device '/dev/bus/usb/%03d/%03d' "$((10#$bus))" "$((10#$number))"
    # The device node can lag the USB inventory. Only retry I/O errors.
    if product=$(tadpole-product "$device"); then
        return 0
    elif [[ $? != 2 ]]; then
        return 1
    fi
    sleep 1
    product=$(tadpole-product "$device")
}

check_radio() {
    local serial product identity=/data/radio.sha256
    if ! read -r serial 2>/dev/null < "$1/serial" || [[ -z "$serial" ]]; then return 2; fi
    read_product "$1" || {
        if [[ $? == 2 ]]; then return 2; fi
        echo "Cannot identify this USB radio. Check factory programming and USB access. Startup paused."
        return 1
    }
    # Programmers can share this bridge ID. Never echo a USB descriptor.
    case "${product^^}" in
        "MESHSTICK 1262") info "USB radio product: MESHSTICK 1262." ;;
        MESHSTICK*) info "USB radio product: MESHSTICK." ;;
        MESHTOAD*) info "USB radio product: MESHTOAD." ;;
        MESHTADPOLE*|"MESH TADPOLE"*) info "USB radio product: MESHTADPOLE." ;;
        *)
            echo "Unsupported CH341 USB product. Disconnect programmers and check the radio's factory programming."
            return 1 ;;
    esac
    radio_id=$(printf '%s\0%s' "$product" "$serial" | sha256sum) || return 1
    radio_id=${radio_id%% *}
    # An interrupted first launch can write settings before the first TCP check.
    # If it wrote nothing, a different stick can still start a fresh node.
    if [[ ! -e "$identity" && -e /data/radio.pending ]]; then
        # A failed fresh start can leave an empty directory. rmdir refuses
        # nonempty directories, including partial writes and hidden files.
        if [[ ! -e /data/config.saved && ! -e /data/module.saved ]]; then
            rmdir prefs 2>/dev/null || true
        fi
        if [[ -e prefs ]]; then identity=/data/radio.pending; fi
    fi
    if [[ -e "$identity" && "$(< "$identity")" != "$radio_id" ]]; then
        echo "Different USB radio detected. Reconnect the original radio. Saved settings were left untouched."
        return 1
    fi
    debug "USB identity check passed."
    local prefs_error="Missing or invalid saved preferences. Startup paused. Stop the app and restore a known-good backup."
    if ! check_prefs; then
        echo "$prefs_error"
        return 1
    fi
}

pid=""
stop_node() {
    [[ -n "$pid" ]] || return 0
    kill -TERM "$pid" 2>/dev/null || true
    # A stopped process needs to resume to handle SIGTERM and flush its settings.
    kill -CONT "$pid" 2>/dev/null || true
    for _ in {1..20}; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
    done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" || true
    remember_config
    pid=""
}
trap 'stop_node; exit 0' TERM INT

# Test containers shorten these intervals. No settings or secrets come from the radio.
stall_timeout=${STALL_TIMEOUT_SECONDS:-90}
refresh_interval=${DISCOVERY_REFRESH_SECONDS:-300}
retry_interval=${DISCOVERY_RETRY_SECONDS:-30}
for interval in "$stall_timeout" "$refresh_interval" "$retry_interval"; do
    [[ "$interval" =~ ^[1-9][0-9]{0,4}$ ]] || exit 1
done

refresh_discovery() {
    # Supervisor deduplicates the same service and configuration. Refresh it
    # after a restart without deleting the user's discovery on USB loss.
    if announce_gateway; then
        if [[ "$announced" == false ]]; then
            info "Announced the radio to Supervisor."
            announced=true
        fi
        announce_at=$((SECONDS + refresh_interval))
    else
        announced=false
        announce_at=$((SECONDS + retry_interval))
        echo "Supervisor discovery failed. Retrying in $retry_interval seconds. Manual TCP setup is available."
    fi
}

monitor_node() {
    local switches progressing=true
    # Even when the mesh is quiet the firmware main loop regularly yields.
    # Do not infer a hang from a missing counter or from a lack of messages.
    switches=$(awk '
        /^State:/ && $2 ~ /^[TtZX]$/ {print "stopped"; exit}
        /^voluntary_ctxt_switches:/ {print $2}
    ' "/proc/$pid/status" 2>/dev/null) || switches=""
    if [[ "$switches" == stopped || ( -n "$switches" && "$switches" == "$last_switches" ) ]]; then
        # A frozen process can keep a listening socket until the watchdog fires.
        progressing=false
    else
        last_switches=$switches
        active_at=$SECONDS
    fi
    if gateway_ready; then
        if [[ "$ready" != true ]]; then
            if [[ ! -e /data/radio.sha256 ]]; then
                mv /data/radio.pending /data/radio.sha256
            fi
            remember_config
            info "Radio listening on TCP port 4403."
            ready=true
        fi
        listening_at=$SECONDS
    elif (( $? > 1 )); then
        if [[ "$ready" != unknown ]]; then
            echo "Cannot inspect TCP listeners. Pausing discovery and the port check until access returns."
        fi
        ready=unknown
        listening_at=$SECONDS
    else
        ready=false
    fi

    if (( SECONDS - listening_at >= stall_timeout )); then
        echo "TCP port 4403 has not been listening for ${stall_timeout}s. Restarting the radio daemon."
    elif (( SECONDS - active_at >= stall_timeout )); then
        echo "No daemon scheduling progress for ${stall_timeout}s. Restarting the radio daemon."
    else
        if [[ "$ready" == true && "$progressing" == true && ( -S "$supervisor_socket" || -n "$supervisor_token" ) && $SECONDS -ge $announce_at ]]; then
            refresh_discovery
        fi
        return 0
    fi
    stop_node
    retry_at=$((SECONDS + 10))
}

remember_config() {
    local name
    for name in config module; do
        if [[ -s prefs/$name.proto && ! -e /data/$name.saved ]]; then
            touch "/data/$name.saved"
        fi
    done
}

last=initial
retry_at=0
while true; do
    scan_usb
    # Keep the liveness marker in RAM, including when startup is paused.
    : > /dev/shm/tadpole-monitor
    if [[ -n "$pid" ]]; then remember_config; fi
    if [[ "$last" != "$found" ]]; then
        stop_node
        last="$found"
        blocked=false
        waiting_for_identity=false
        retry_at=0
        case "$found" in
            "") info "Waiting for MeshTadpole USB. Attach the antenna before plugging it in." ;;
            multiple) echo "Multiple CH341 SPI devices found. Connect just one MeshTadpole." ;;
            *)
                info "CH341 SPI device detected. Checking the MeshTadpole profile."
                ;;
        esac
    fi

    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
        status=0
        wait "$pid" || status=$?
        pid=""
        retry_at=$((SECONDS + 10))
        echo "Radio daemon exited ($status). Retrying in 10 seconds if still attached."
    fi
    if [[ -n "$found" && "$found" != multiple && -z "$pid" && "$blocked" == false && $SECONDS -ge $retry_at ]]; then
        check_radio "${found%:*}" || {
            if [[ $? == 2 ]]; then
                if [[ "$waiting_for_identity" == false ]]; then
                    echo "Cannot identify this USB radio yet. Retrying every 10 seconds. Check USB access and the serial number."
                    waiting_for_identity=true
                fi
                retry_at=$((SECONDS + 10))
            else
                blocked=true
            fi
            continue
        }
        waiting_for_identity=false
        # The daemon selects its own bridge. Discard a stale USB check.
        scan_usb
        [[ "$found" == "$last" ]] || continue
        if [[ ! -e /data/radio.sha256 ]]; then
            printf '%s\n' "$radio_id" > /data/radio.tmp
            mv /data/radio.tmp /data/radio.pending
        fi
        remember_config
        debug "Saved preference checks passed."
        info "Starting the radio daemon on internal TCP port 4403."
        "${restrict[@]}" stdbuf -oL -eL meshtasticd --config=/etc/meshtasticd/config.yaml --fsdir=/data/node \
            > >(daemon_events) 2>&1 &
        pid=$!
        announce_at=0
        announced=false
        ready=false
        listening_at=$SECONDS
        active_at=$SECONDS
        last_switches=""
    fi
    if [[ -n "$pid" ]]; then
        monitor_node
    fi
    sleep 2
done
