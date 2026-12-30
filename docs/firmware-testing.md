# Firmware Testing (Phase 2 Foundation)

## Status
Phase 2 code is implemented as a **foundation**. Hardware/WSS live validation is **pending on-device** in this environment.

## Automated / static checks run in repo
- `pnpm --filter @smartbox/contracts test` (contracts regression; MQTT topics/payload contracts)
- Static review for safety invariants:
  - No `setInsecure` usage
  - Boot-safe lock init in `setup()` path (`lockController.beginSafe()` before Wi-Fi/MQTT)
  - OTP payload not logged (redacted diagnostics helpers)
  - Q15=C: `doorState` fixed to `UNKNOWN`, separate `actuatorInferredDoorState`
  - Unlock gated by `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW` + `SMARTBOX_Q15_RISK_ACCEPTED` + `SMARTBOX_FLYBACK_INSTALLED` (enabled for the owner-authorized Phase 4 build; override to 0 via build defines for mock-only builds)
  - `OTP_VERIFYING` leaves via `access.grant`/`access.reject` or `SMARTBOX_OTP_VERIFY_TIMEOUT_MS` (never stuck indefinitely)

## Required on-device spike (blocking for Phase 2 exit confidence)
1. Flash ESP32 WROOM-32 with Arduino IDE.
2. Configure Wi-Fi and device MQTT credentials in gitignored `firmware/esp32/SmartPackageBox/src/secrets.h` (or build defines), using `MQTT_DEVICE_USERNAME`/`MQTT_DEVICE_PASSWORD` from the homelab `.env`. Root CA (ISRG Root X1) and WSS endpoint `wss://mqtt.wahidaziz.space:443/` are already set in `firmware/esp32/SmartPackageBox/src/config.h`.
3. Confirm serial logs show:
   - boot-safe lock applied
   - Wi-Fi connect
   - TLS/WSS handshake OK
   - MQTT CONNECT + SUBSCRIBE OK
   - status/health publishes succeed
4. Confirm broker receives retained status online/offline (LWT).
5. Confirm command subscription receives backend test command on `commands/#`.
6. Confirm reconnect publishes `sync/request` and device enters `RECOVERY_REQUIRED` until `sync/response`.

## FSM / command mock checks (manual or bench harness)
- Invalid JSON / wrong schemaVersion / wrong deviceId => ignored
- Expired command (`expiresAt`) => ignored + ack duplicate/expired path
- Duplicate `commandId` => ignored
- `access.grant` when not synced/idle => rejected ack
- `access.grant` when valid => mock unlock only (no physical energize), state transitions logged
- `maintenance.calibration` TARE / SET_CALIBRATION_FACTOR accepted only when no active transaction and scale valid
- `delivery.finish-request` only when stable + >= min weight + <= capacity

## Keypad checks
- Verifikasi pin map: rows `{13,12,14,27}`, cols `{26,25,33,32}` (sama dengan sketch uji `Keypad.h`); tekan **setiap** tombol 0–9, `*`, `#`, `A`, `B`, `C`, `D` satu per satu dan cocokkan dengan log `digit accepted (len=N, value redacted)` / aksi kunci — tidak ada tombol yang mati atau salah petakan
- Respons tap cepat (~30–50 ms, 6 digit berturut-turut) tidak ada digit yang terlewat; `#` langsung memicu `OTP submit requested`
- Debounce: tekan tahan satu tombol hanya menghasilkan satu event; tekan berulang dengan jeda ≥30 ms tetap terbaca semua
- Digits append to 6-char buffer
- `*` clears buffer
- `#` submits only when 6 digits
- `A` finish key only meaningful in package loading/waiting door open
- `B/C/D` no-op (log "dashboard-only calibration")
- OTP buffer auto-clears after idle timeout

## Scale checks (20kg)
- HX711 init/tare baseline
- stable/unstable detection (`SMARTBOX_WEIGHT_STABLE_MS`)
- overload > 20000g => `OVERLOAD`
- disconnect/fault => `FAULT`
- calibration factor default `100.085` (library `HX711_ADC`)

## Safety / gate checks (must pass before Phase 4)
- [ ] Relay default locked at boot/reset/power cycle (repeat 10x)
- [ ] No unlock pulse during boot/reset
- [ ] Flyback/TVS installed before any solenoid energize test
- [ ] Solenoid current/driver/logic level verified
- [ ] Duty-cycle limit tested
- [ ] Mechanical override available
- [ ] Q15 risk acceptance signed (`docs/planning/04-risk-acceptance-door-state.md`) before Phase 4

## Troubleshooting: LCD stuck di "Verifikasi... Mohon tunggu"
Jika dashboard sudah `ACCESS_GRANTED` tetapi LCD tetap `Verifikasi...` dan relay/solenoid tidak bergerak, cek `DeviceEvent` untuk `access.ack`:
- `reason: "physical_gate_blocked"` → firmware build masih mematikan `SMARTBOX_Q15_RISK_ACCEPTED`, `SMARTBOX_FLYBACK_INSTALLED`, atau `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW`. Rebuild/flash firmware dengan ketiga gate = `1` (dan set `FLYBACK_INSTALLED=true` di `.env` server agar konsisten).
- `reason: "device_not_ready"` → perangkat belum menerima `sync.response` atau scale dalam kondisi `FAULT`/`OVERLOAD`.
- Tidak ada `access.ack` sama sekali → cek subscription `smartbox/v1/spb-001/commands/#` dan log outbox worker; sejak perbaikan ini `OTP_VERIFYING` otomatis keluar setelah `SMARTBOX_OTP_VERIFY_TIMEOUT_MS` (30 detik) ke `RECOVERY_REQUIRED`.

## Known limitation (Phase 2)
- WebSocket MQTT client is a minimal custom wrapper for Arduino (`WiFiClientSecure` + WS framing). It requires real-device validation against Cloudflare/Mosquitto path `/`.
- PubSubClient is used for MQTT protocol handling; QoS/flow should be validated on-device.
