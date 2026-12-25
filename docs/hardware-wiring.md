# Hardware Wiring (Phase 2 - ESP32 WROOM-32)

> Status: **planning/foundation reference**. Pin map must be verified on actual ESP32 WROOM-32 board before flash. No physical solenoid transaction flow in Phase 2.

## Board
- MCU: ESP32 WROOM-32 (Arduino framework)
- Power: 12V adapter -> solenoid supply + buck converter 12V->5V for ESP32 board (common ground)
- Logic: 3.3V GPIO

## Pin map (proposed, verify boot-strap safety)

| Function | ESP32 GPIO | Notes |
|---|---:|---|
| Relay IN | GPIO17 | Active-low default in config; confirm module polarity |
| HX711 DT | GPIO19 | Final wiring in `config.h` |
| HX711 SCK | GPIO18 | Final wiring in `config.h` |
| I2C SDA (LCD 16x2) | GPIO21 | Default ESP32 I2C SDA |
| I2C SCL (LCD 16x2) | GPIO22 | Default ESP32 I2C SCL |
| Keypad Row 1..4 | GPIO13, GPIO12, GPIO14, GPIO27 | GPIO12 is boot-sensitive on some boards; move if strap issue observed |
| Keypad Col 1..4 | GPIO26, GPIO25, GPIO33, GPIO32 | Urutan ini sudah tervalidasi dengan sketch uji 4x4; jangan ditukar tanpa menyelaraskan `config.h` |

## LCD 16x2 I2C
- Address: `0x27` (common) or `0x20/0x3F` depending module; confirm with I2C scanner
- Power: 5V VCC (module dependent) + GND common
- SDA/SCL to GPIO21/GPIO22

## Keypad 4x4 (matrix)
- Pin rows/cols didefinisikan di `firmware/esp32/SmartPackageBox/src/config.h` (`SMARTBOX_KEYPAD_ROW_PINS` / `SMARTBOX_KEYPAD_COL_PINS`) dan dipakai oleh `firmware/esp32/SmartPackageBox/src/keypad.cpp`
- Kolom `GPIO26, GPIO25, GPIO33, GPIO32` harus sama dengan sketch uji Keypad.h yang sudah terbukti responsif; urutan kolom menentukan pemetaan `KEYMAP` (`1,2,3,A` / ... / `*,0,#,D`)
- Keys: digits, `*` clear, `#` submit, `A` finish, `B/C/D` no-op (dashboard-only calibration)

## HX711 + 20kg Load Cell
- Load cell: 20kg
- HX711 VCC: 3.3V/5V per module spec (prefer stable 3.3V logic compatible)
- DT -> GPIO19, SCK -> GPIO18 (per `SMARTBOX_PIN_HX711_DT` / `SMARTBOX_PIN_HX711_SCK` in `config.h`)
- Calibration factor initial: `100.085` (validated with `HX711_ADC` lib; tunable via dashboard command)

## Relay / Solenoid (SAFETY CRITICAL)
- Solenoid: 12V, power-to-unlock
- Relay module: high/low trigger selectable (config `SMARTBOX_RELAY_ACTIVE_LOW`)
- **Flyback diode/TVS is mandatory before Phase 4 / physical energizing tests**
- Use separate 12V solenoid supply; do not power solenoid from ESP32
- Add driver/transistor/MOSFET stage as required by relay/solenoid current; do not drive coil directly from GPIO
- Common ground: ESP32 GND, relay GND, buck GND, HX711 GND, LCD GND

## Reed Switch / Door Sensor
- Q15=C: **No reed switch installed**
- `doorState` must remain `UNKNOWN`
- Firmware reports `actuatorInferredDoorState` (INFERRED_OPEN/CLOSED/UNKNOWN) as inference only

## Boot-safe requirement
- GPIO17 initialized to LOCK level before Wi-Fi/MQTT starts
- No unlock pulse on boot/reset/brownout (must be tested repeatedly)
- Solenoid must remain disconnected from automatic flow until Phase 4 gates pass

## Bench test checklist (before any real solenoid transaction)
- [ ] Verify GPIO boot behavior with scope/logic observation
- [ ] Confirm relay inactive at boot/reset
- [ ] Install flyback/TVS
- [ ] Confirm 12V supply current rating and buck stability
- [ ] Confirm keypad scan map
- [ ] Confirm LCD I2C address
- [ ] Confirm HX711 readings and tare stability
- [ ] Confirm emergency mechanical override exists
