# Phase 2 Implementation Report (Firmware Foundation)

Date: 2026-12-20
Phase: 2 (foundation)

## Implemented
- Added Arduino ESP32 WROOM-32 firmware scaffold under `firmware/esp32/`.
- Implemented modular components:
  - `config.h` (pins/timing/defaults/safety gates)
  - `app_state` enums/helpers
  - `lock_controller` (boot-safe lock, relay polarity config, duty-cycle limit, unlock gated)
  - `wifi_manager` (reconnect/backoff)
  - `websocket_mqtt_client` (TLS verify via `WiFiClientSecure`, WSS upgrade path, no `setInsecure`)
  - `mqtt_client` (PubSubClient over WSS transport, subscribe commands, LWT retained status)
  - `message_codec` (envelope/event/command JSON build/parse, UUID/ISO helpers)
  - `keypad`, `display` (LCD 16x2 I2C), `load_cell` (HX711 20kg, tare/calibration factor)
  - `door_sensor` (always UNKNOWN), `actuator_inference` (Q15=C inferred state only)
  - `device_storage` (NVS calibration factor + bounded command dedupe cache)
  - `diagnostics` (redaction helpers; no OTP/secret logging)
- Main sketch: `SmartPackageBox.ino` with FSM, reconnect/sync flow, command handling, telemetry/health publishing.

## Safety invariants preserved
- `doorState` remains `UNKNOWN` (no reed switch).
- Actuator inference separated as `actuatorInferredDoorState` (never door proof).
- `lockVerified=false` always.
- Unlock path is safety-gated (`SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW=0`, `SMARTBOX_Q15_RISK_ACCEPTED=0`).
- No OTP/secret values logged.
- TLS verify enabled; no insecure mode.
- Calibration/transaction safety: calibration rejected when transaction active (and scale checks applied).

## Not completed / pending verification (environment/hardware limits)
- No on-device build/flash/WSS handshake test executed in this environment.
- No physical relay/solenoid/HX711/keypad/LCD bench validation.
- WebSocket MQTT transport is a minimal custom wrapper and requires real-device spike against Cloudflare + Mosquitto.

## Gate status
- Phase 2 code foundation: **implemented**
- Phase 2 hardware/WSS acceptance: **pending manual on-device verification** (see `docs/firmware-testing.md`)

## Files added
- `firmware/esp32/*`
- `docs/hardware-wiring.md`
- `docs/firmware-testing.md`
- `docs/planning/phase-2-implementation-report.md`
