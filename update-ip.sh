#!/usr/bin/env bash
# Keeps HOST_IP in .env equal to this machine's current LAN IP.
#
#   ./update-ip.sh              update .env if the IP changed, and apply it
#   ./update-ip.sh --install    also check every minute, and at boot
#   ./update-ip.sh --uninstall  stop checking automatically
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$DIR/.env"
UNIT=eb-update-ip
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

update() {
    [ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE: copy .env.example first." >&2; exit 1; }
    cd "$DIR"

    # Address used to reach the internet. Nothing is sent to 1.1.1.1.
    local ip current backup running
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' || true)"
    if [ -z "$ip" ]; then
        echo "No network right now: HOST_IP was not changed."
        return 0
    fi

    current="$(sed -n 's/^HOST_IP=//p' "$ENV_FILE" | tail -n 1)"
    if [ "$ip" = "$current" ]; then
        echo "HOST_IP is already $ip."
        return 0
    fi

    # Checked before editing, so a Docker error leaves .env as it was and is retried.
    running="$(docker compose ps -q)"

    backup="$(cat "$ENV_FILE")"
    if grep -q '^HOST_IP=' "$ENV_FILE"; then
        sed -i "s/^HOST_IP=.*/HOST_IP=$ip/" "$ENV_FILE"
    else
        printf '\nHOST_IP=%s\n' "$ip" >> "$ENV_FILE"
    fi
    echo "HOST_IP: ${current:-none} -> $ip"

    # Only the services that use HOST_IP restart; a stopped app stays stopped.
    if [ -z "$running" ]; then
        echo "The app is not running: start it with docker compose up -d."
    elif ! docker compose up -d mediamtx frontend; then
        printf '%s\n' "$backup" > "$ENV_FILE"
        echo "Docker could not apply the change: .env was restored." >&2
        exit 1
    fi
}

install_timer() {
    mkdir -p "$UNIT_DIR"
    cat > "$UNIT_DIR/$UNIT.service" <<UNIT_FILE
[Unit]
Description=Keep HOST_IP updated for EB Music Studio

[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$DIR/update-ip.sh"
UNIT_FILE
    cat > "$UNIT_DIR/$UNIT.timer" <<UNIT_FILE
[Unit]
Description=Check the LAN IP for EB Music Studio every minute

[Timer]
OnStartupSec=20s
OnUnitInactiveSec=1min
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT_FILE
    systemctl --user daemon-reload
    systemctl --user enable "$UNIT.timer"
    systemctl --user restart "$UNIT.timer"
    # Without this, it would only run while the user is logged in.
    loginctl enable-linger "$(id -un)" \
        || echo "To run it without logging in: sudo loginctl enable-linger $(id -un)" >&2
    echo "Done: the IP is checked every minute."
}

uninstall_timer() {
    systemctl --user disable --now "$UNIT.timer" || true
    rm -f "$UNIT_DIR/$UNIT.service" "$UNIT_DIR/$UNIT.timer"
    systemctl --user daemon-reload
    echo "Automatic check removed."
}

case "${1:-}" in
    "") update ;;
    --install) update; install_timer ;;
    --uninstall) uninstall_timer ;;
    *) sed -n '2,6s/^# \{0,1\}//p' "${BASH_SOURCE[0]}"; exit 1 ;;
esac
