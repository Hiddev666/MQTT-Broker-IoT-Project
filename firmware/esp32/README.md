# Smart Package Box Firmware (Phase 2 Foundation)

- Board: **ESP32 WROOM-32 (ESP32 Dev Module)**
- Framework: **Arduino (Arduino IDE / Arduino CLI)**
- Phase: **2 - foundation (no physical unlock in transactional flow)**

## Safety gates (default ON)
- `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW=0`
- `SMARTBOX_Q15_RISK_ACCEPTED=0`
- `doorState` is always `UNKNOWN` (no reed switch)
- Actuator state is reported as **`actuatorInferredDoorState`** (`INFERRED_OPEN/CLOSED/UNKNOWN`) and **must not be treated as door proof**
- `lockVerified` is always `false` (no lock-position sensor)

## Build / flash (Arduino IDE)
1. Install ESP32 board support (Espressif ESP32 Arduino core).
2. Install libraries from `libraries.txt`.
3. Open `firmware/esp32/SmartPackageBox.ino`.
4. Select board: **ESP32 Dev Module** (ESP32 WROOM-32), set correct COM port.
5. Copy/adjust values in `src/config.h` (or use build defines) for local test:
   - Wi-Fi SSID/password
   - MQTT username/password (device credential)
   - Device ID (`spb-001`)
   - TLS root CA PEM for `mqtt.wahidaziz.space`
6. Flash.

## Provisioning / secrets
- Do **not** commit real Wi-Fi/MQTT credentials.
- Real credentials belong in device NVS/provisioning flow (or local uncommitted config for bench test only).

## MQTT (Phase 2)
- Endpoint: `wss://mqtt.wahidaziz.space:443/` (path `/` default, configurable)
- TLS verify: **enabled** (`setInsecure` forbidden)
- LWT retained status: offline
- Subscribe: `smartbox/v1/{deviceId}/commands/#`
- Publishes status/health/telemetry/sync and event topics from contracts.

## Important
- This phase is for foundation + mock/integration readiness.
- **Do not connect solenoid to automatic transactional flow** until Phase 4 gates pass (flyback/TVS, boot-safe tests, waiver Q15=C, owner confirmation).
