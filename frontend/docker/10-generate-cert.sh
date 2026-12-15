#!/bin/sh
# Creates a self-signed certificate the first time the container starts.
# It is kept in the "certs" volume, so phones only need to accept it once.
set -e

CERT_DIR=/etc/nginx/certs
CERT="$CERT_DIR/eb.crt"
KEY="$CERT_DIR/eb.key"
HOST_IP_FILE="$CERT_DIR/host_ip"

mkdir -p "$CERT_DIR"

# Regenerate if the LAN IP changed, so the certificate keeps matching it.
if [ -f "$CERT" ] && [ "$(cat "$HOST_IP_FILE" 2>/dev/null)" = "$HOST_IP" ]; then
    exit 0
fi

SAN="DNS:localhost,IP:127.0.0.1"
[ -n "$HOST_IP" ] && SAN="$SAN,IP:$HOST_IP"

openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
    -keyout "$KEY" -out "$CERT" \
    -subj "/CN=EB Music Studio" \
    -addext "subjectAltName=$SAN" 2>/dev/null

echo "$HOST_IP" > "$HOST_IP_FILE"
echo "Generated self-signed certificate for $SAN"
