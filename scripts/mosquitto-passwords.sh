#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

: "${MQTT_PASSWORD:?Set MQTT_PASSWORD in .env before generating passwords}"
: "${MQTT_DEVICE_PASSWORD:?Set MQTT_DEVICE_PASSWORD in .env before generating passwords}"

if [[ "$MQTT_PASSWORD" == CHANGE_ME* || "$MQTT_DEVICE_PASSWORD" == CHANGE_ME* ]]; then
  echo "Refusing to use placeholder MQTT passwords. Edit .env first." >&2
  exit 1
fi

cp "$ROOT/infra/mosquitto/acl.example" "$ROOT/infra/mosquitto/acl"

docker run --rm \
  -e "MQTT_PASSWORD=$MQTT_PASSWORD" \
  -e "MQTT_DEVICE_PASSWORD=$MQTT_DEVICE_PASSWORD" \
  -v "$ROOT/infra/mosquitto:/mosquitto/config" \
  eclipse-mosquitto:2.0.23@sha256:6a332cc7a8dbe011cbc076180cbb76b37c6f0f55809682ea08e7980ef0112ad9 \
  sh -c 'mosquitto_passwd -b -c /mosquitto/config/passwd smartbox-backend "$MQTT_PASSWORD" && mosquitto_passwd -b /mosquitto/config/passwd spb-001 "$MQTT_DEVICE_PASSWORD"'

chmod 600 "$ROOT/infra/mosquitto/passwd" "$ROOT/infra/mosquitto/acl"
echo "Generated infra/mosquitto/passwd and infra/mosquitto/acl (gitignored)."
