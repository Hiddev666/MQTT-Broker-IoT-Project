# Smart Package Box Firmware (Phase 2 Foundation)

- Board: **ESP32 WROOM-32 (ESP32 Dev Module)**
- Framework: **Arduino (Arduino IDE / Arduino CLI)**
- Phase: **4 - physical delivery (Q15=C, solenoid-inferred door state)**

## Safety gates (owner-authorized Phase 4 build)
- `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW=1`
- `SMARTBOX_Q15_RISK_ACCEPTED=1` (Q15=C waiver signed 2026-12-20)
- `SMARTBOX_FLYBACK_INSTALLED=1` (flyback/TVS installed)
- All three default to `1` in `src/config.h` via `#ifndef`, and can be forced back to `0`
  with Arduino CLI build defines (`-D SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW=0` etc.)
  for bench/mock-only builds. On the physical box they must stay `1`, matching
  `FLYBACK_INSTALLED=true` and `Q15_RISK_ACCEPTED=true` on the server `.env`;
  otherwise a valid `access.grant` is acked as `physical_gate_blocked` and the LCD
  remains on `Verifikasi...`.
- `doorState` is always `UNKNOWN` (no reed switch)
- Actuator state is reported as **`actuatorInferredDoorState`** (`INFERRED_OPEN/CLOSED/UNKNOWN`) and **must not be treated as door proof**
- `lockVerified` is always `false` (no lock-position sensor)

## Build / flash (Arduino IDE)
1. Install ESP32 board support (Espressif ESP32 Arduino core).
2. Install libraries from `libraries.txt`.
3. Open `firmware/esp32/SmartPackageBox/SmartPackageBox.ino`.
4. Select board: **ESP32 Dev Module** (ESP32 WROOM-32), set correct COM port.
5. Copy `src/secrets.example.h` to `src/secrets.h` (gitignored) and fill, or pass build defines:
   - `SMARTBOX_WIFI_SSID` / `SMARTBOX_WIFI_PASSWORD`
   - `SMARTBOX_MQTT_USERNAME` / `SMARTBOX_MQTT_PASSWORD` (device user `MQTT_DEVICE_USERNAME` / `MQTT_DEVICE_PASSWORD` from homelab `.env`, **not** `smartbox-backend`)
   - `SMARTBOX_DEVICE_ID` (default `spb-001`, matches ACL topic filter)
6. Flash.

## Provisioning / secrets
- Do **not** commit real Wi-Fi/MQTT credentials; `src/secrets.h` is gitignored.
- Real credentials belong in device NVS/provisioning flow (or local uncommitted `src/secrets.h` for bench test only).
- Public MQTT endpoint is fixed in `src/config.h`: `wss://mqtt.wahidaziz.space:443/`, TLS verification enabled, root CA = Let's Encrypt **ISRG Root X1** (verified against the live `mqtt.wahidaziz.space` chain).

## LCD boot stages
- During boot/connection the 16x2 LCD shows staged milestones only (no raw log flood):
  `SmartBox Boot / Boot safe / OK` → `WiFi / Menghubungkan...` → `WiFi OK / Sinkron jam NTP` → `WSS / Menghubungkan...` → `WSS / TLS + WS upgrade` → `MQTT / Terhubung`.
- After `sync.response`, the LCD returns to normal state display. Full diagnostics remain on Serial Monitor (115200).

## MQTT (Phase 2)
- Endpoint: `wss://mqtt.wahidaziz.space:443/` (path `/` default, configurable)
- TLS verify: **enabled** (`setInsecure` forbidden)
- LWT retained status: offline
- Subscribe: `smartbox/v1/{deviceId}/commands/#`
- Publishes status/health/telemetry/sync and event topics from contracts.

## Important
- This phase is for foundation + mock/integration readiness.
- Transactional solenoid unlock is enabled only after Phase 4 gates pass (flyback/TVS, boot-safe tests, waiver Q15=C, owner confirmation); for bench/mock-only builds set `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW=0` via build defines.
