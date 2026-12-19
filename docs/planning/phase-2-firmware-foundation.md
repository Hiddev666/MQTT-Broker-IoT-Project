# Phase 2 — Firmware Foundation

| Metadata | Value |
|---|---|
| Fokus | Modul firmware ESP32, FSM lokal, I/O, Wi-Fi, MQTT WSS, boot-safe |
| Gate masuk | Phase 0 kontrak siap; Phase 1 WSS teruji; Q1/Q2/Q3/Q4/Q5/Q6/Q12/Q13/Q15 dijawab; **waiver Q15=C blocking Phase 4** |
| Gate keluar | Arduino WROOM-32 connect/subscribe/publish + I/O meja uji lolos; spike WSS library lolos; **gate fisik solenoid lulus sebelum Phase 4** |
| Status | **Rencana — belum diimplementasi** |
| Requirement | PRD §6.3/6.4, §7.2, §12, §13, §14, §25.4, AC-03/04/06/09 |

---

## 1. Tujuan

Membangun firmware yang aman dan teramati sebelum alur bisnis backend terhubung. Fase ini membuktikan perangkat dapat membaca sensor, menerima command valid, dan tetap fail-secure saat jaringan/restart — tanpa mengklaim transaksi selesai.

**Batasan penting:** pada akhir Phase 2, solenoid boleh diuji di meja uji dengan harness manual, tetapi **belum boleh disambung ke alur otomatis transaksi**. Itu ada di Phase 4.

---

## 2. Ruang lingkup

### Termasuk

- Firmware Arduino untuk **ESP32 WROOM-32** (Arduino IDE), modul `app_state`, `keypad`, `display` (LCD 16x2 I2C), `load_cell`, `lock_controller`, `wifi_manager`, `mqtt_client`, `message_codec`, `device_storage`, `diagnostics`.
- Modul `door_sensor` menghasilkan `doorState = UNKNOWN`; modul baru `actuator_inference` menghasilkan `actuatorInferredDoorState` dari solenoid/relay (Q15=C/ADR-021), bukan dari sensor pintu.
- FSM sesuai PRD §7.2, termasuk `RECOVERY_REQUIRED`, dengan penyesuaian tanpa reed.
- Boot-safe GPIO init sebelum Wi-Fi/network.
- Keypad 4x4: digit, `*` clear, `#` submit 6 digit, `A` finish; B/C/D **no-op** karena kalibrasi lewat dashboard (ADR-017).
- HX711: load cell 20 kg, calibration factor awal `101.785`, tare eksplisit via dashboard/config, filtering, stability check ≥2 detik, overload/disconnect detection.
- Abstraksi `lock()` / `unlock()` yang tidak bergantung HIGH/LOW; relay high/low trigger dari config; solenoid 12 V power-to-unlock.
- **Flyback/TVS wajib ditambahkan** karena owner menyatakan belum ada (ADR-018).
- Wi-Fi reconnect + MQTT WSS + TLS verification + LWT; spike library WSS Arduino.
- Publish health/status/telemetry; subscribe command hanya topic sendiri, termasuk `commands/maintenance/calibration`.
- Command validation: `commandId`, `expiresAt`, `transactionId`/`requestId`, `action`, state aman.
- Recovery sync request/response setelah reconnect/restart.
- Log diagnostic tanpa OTP/secret.

### Tidak termasuk

- Validasi OTP oleh firmware (backend saja).
- Penyelesaian transaksi final (Phase 4, bersyarat waiver Q15=C).
- Sensor pintu fisik/reed switch tidak dipasang; `doorState` tetap `UNKNOWN` (Q3/Q4/Q15=C). Status solenoid masuk `actuatorInferredDoorState`.
- Mode maintenance via tombol B/C/D (Q12; ADR-017).
- Notifikasi WhatsApp (Phase 6).
- Dashboard (Phase 5).
- OTA (out of scope MVP).

---

## 3. Urutan kerja rencana

### WP2.1 — Konfirmasi hardware & pin map

1. Board/framework sudah dikonfirmasi (Q1): **ESP32 WROOM-32 + Arduino IDE/Arduino framework**. Spike build/toolchain di awal WP.
2. Verifikasi pin:
   - referensi awal HX711 `DT=GPIO4`, `SCK=GPIO5`; relay `GPIO26` — **bukan pin final**.
   - cek boot-strapping pin, konflik I2C LCD, keypad, HX711, dan relay.
3. Display (Q6): **LCD 16x2 I2C**; alamat I2C dan pin SDA/SCL masuk wiring doc.
4. Load cell (Q5): **20 kg**, HX711 sudah terpasang, calibration factor awal `101.785`. Konfirmasi posisi sensor dan beban uji.
5. Reed switch (Q3): **tidak dipasang**. Q15=C dipilih: `door_sensor` tetap `UNKNOWN`; status solenoid masuk `actuatorInferredDoorState`. Jangan mencatatnya sebagai `DoorState`.

**Output:** `docs/hardware-wiring.md` berisi pin map final, alasan, dan status Q15.

### WP2.2 — Boot-safe & lock abstraction

1. Inisialisasi GPIO ke kondisi aman **sebelum** Wi-Fi dimulai.
2. Pastikan tidak ada pulse unlock saat boot/brownout/reset.
3. `lock_controller` menyediakan `unlock()`, `lock()`, `getActuatorState()`.
4. Polarity `activeLow`/`activeHigh` dari config, bukan if-else di business logic.
5. Duty cycle solenoid dibatasi; **flyback/TVS wajib ditambahkan** (owner: belum ada), driver high/low trigger dari config, catu 12 V solenoid + buck 12→5 V ESP32 dengan ground bersama (Q2/ADR-018).
6. Sediakan mechanical override fisik (dokumentasi + checklist).

**Output:** gate fisik partial: boot-safe + polarity + duty cycle + override.

### WP2.3 — Sensor & keypad

1. Keypad scanner dengan debounce dan buffer maksimal 6 digit.
2. Text mask/display: jangan simpan OTP setelah verify; auto-clear buffer setelah idle.
3. `door_sensor`: tanpa reed, hasil **selalu `UNKNOWN`**. `actuator_inference` memetakan relay UNLOCK→`INFERRED_OPEN`, LOCK→`INFERRED_CLOSED`, lain→`UNKNOWN`; publish ke `events/actuator/inferred-state` sebagai indikasi, bukan bukti sensor.
4. HX711: load cell 20 kg, factor `101.785`, median/moving average, stability window ≥2 detik, overload (> kapasitas)/negative/timeout detection.
5. Jangan auto-tare saat restart bila ada ambiguity paket; tare/calibration hanya via command owner dari dashboard (ADR-017).
6. Tombol B/C/D no-op; jangan ada jalur kalibrasi fisik yang bisa diakses kurir.

**Output:** sensor diagnostics lebih lengkap dari sekadar nilai mentah.

### WP2.4 — FSM lokal

Implementasikan transisi PRD §7.2. Invariant:

- `UNLOCKING` hanya bisa masuk setelah command grant valid; solenoid bukan pemicu lokal.
- Q15=C: `actuatorInferredDoorState = INFERRED_OPEN` setelah command UNLOCK diterapkan; ini hanya indikasi untuk FSM, bukan `DoorState`.
- `WAITING_DOOR_OPEN` timeout → `RECOVERY_REQUIRED` bila tidak ada konfirmasi finish; jangan mengklaim `CLOSED`.
- `FINISH_CHECK` belum mengubah state backend; hanya menyiapkan payload finish request.
- `WAITING_DOOR_CLOSE → LOCKING` setelah finish diterima; `actuatorInferredDoorState = INFERRED_CLOSED` setelah command LOCK diterapkan. `doorState` tetap `UNKNOWN`.
- `RECOVERY_REQUIRED → CONNECTING` setelah self-check & sync.
- Semua completion dari inferensi hanya aktif jika `Q15_RISK_ACCEPTED=true`; lihat `04-risk-acceptance-door-state.md`.

**Output:** FSM unit-testable dengan sensor/actuator mock.

### WP2.5 — Wi-Fi, MQTT WSS, TLS, LWT

1. Wi-Fi manager dengan reconnect/backoff.
2. MQTT client:
   - URI `wss://mqtt.wahidaziz.space:443/` dari config `MQTT_WS_PATH`;
   - TLS verify aktif, CA bundle publik + NTP/CRT (Q13 default); `setInsecure` dilarang;
   - LWT publish status `offline` retained;
   - subscribe hanya `smartbox/v1/{deviceId}/commands/#`;
   - QoS 1 untuk event/command; telemetry QoS 0/1.
   - **Spike wajib:** library Arduino yang mendukung MQTT over WSS + TLS verify (mis. `espMqttClient`/alternatif). Jika tidak memenuhi, buat ADR baru sebelum lanjut.
3. Lacak tahap terpisah: WS connected → MQTT CONNECT → SUBSCRIBE → sync.
4. Reconnect exponential backoff + jitter.
5. Setelah reconnect: status + telemetry + `sync/request`.
6. Device tidak terima transaksi baru sebelum sync sukses.

**Output:** koneksi eksternal stabil dan teramati.

### WP2.6 — Command handling & idempotensi

1. Validasi command sesuai `02-contracts-invariants.md` §5, termasuk `UNLOCK`, `TARE`, `SET_CALIBRATION_FACTOR`.
2. Simpan processed `commandId` dalam bounded cache/NVS.
3. Tolak command stale/duplicate/unknown action dan calibration saat transaksi aktif.
4. Kirim `access/ack` atau `events/maintenance/calibration-result` setelah command diproses.
5. Tidak pernah log OTP atau payload mentah.

**Output:** negative test stale/duplicate command lolos.

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
firmware/esp32/SmartPackageBox.ino
firmware/esp32/src/config.h
firmware/esp32/src/app_state.h/.cpp
firmware/esp32/src/keypad.h/.cpp
firmware/esp32/src/display.h/.cpp        (LCD 16x2 I2C)
firmware/esp32/src/door_sensor.h/.cpp    (selalu UNKNOWN tanpa reed)
firmware/esp32/src/actuator_inference.h/.cpp (Q15=C: INFERRED_OPEN/CLOSED)
firmware/esp32/src/load_cell.h/.cpp      (20 kg, factor 101.785)
firmware/esp32/src/lock_controller.h/.cpp
firmware/esp32/src/wifi_manager.h/.cpp
firmware/esp32/src/mqtt_client.h/.cpp
firmware/esp32/src/message_codec.h/.cpp
firmware/esp32/src/device_storage.h/.cpp
firmware/esp32/src/diagnostics.h/.cpp
firmware/esp32/libraries.txt             (versi library dipin)
docs/hardware-wiring.md
docs/firmware-testing.md
```

Struktur final mengikuti konvensi sketch Arduino IDE; opsi PlatformIO dapat dicatat di ADR baru bila diperlukan.

---

## 5. Verifikasi & test

### Unit / host test (mock peripherals)

- FSM transition valid/invalid.
- Keypad 6 digit, `*` clear, `#` submit, idle clear, `A` hanya di state diizinkan.
- `door_sensor` menghasilkan `UNKNOWN`; `actuator_inference` memetakan UNLOCK/LOCK ke `INFERRED_OPEN/CLOSED` dan tidak pernah ke `DoorState`.
- HX711 tare via dashboard command, filter, stable/unstable, overload 20 kg, negative, timeout, factor `101.785`.
- Command validation: stale, wrong device, wrong transaction, duplicate `commandId`.
- Redaction: no OTP in serial log.

### Hardware/meja uji

- Setiap tombol keypad terbaca benar.
- Relay default aman saat boot/reset/power cycle.
- Active-low vs active-high sesuai modul aktual (Q2: high/low trigger).
- Flyback/TVS terpasang dan tidak ada spike saat relay switching.
- Tanpa reed: `doorState=UNKNOWN`; relay UNLOCK/LOCK menghasilkan `actuatorInferredDoorState`, bukan `DoorState`.
- Kalibrasi load cell 20 kg dengan beban uji + factor `101.785`, via command dashboard.
- Wi-Fi/MQTT disconnect di setiap state utama.
- WSS handshake + MQTT CONNECT/SUBSCRIBE terpisah.

### Gate fisik wajib sebelum Phase 4

- [ ] Tegangan/arus solenoid dan driver sesuai spesifikasi.
- [ ] Logic level 3.3 V ESP32 kompatibel dengan relay/driver.
- [ ] Flyback/TVS **sudah ditambahkan** dan catu 12 V + buck 5 V benar (owner awalnya tidak punya flyback).
- [ ] Duty cycle aman; tidak energize terus-menerus tanpa desain yang mendukung.
- [ ] Boot/reset tidak menghasilkan pulse unlock (diuji berulang).
- [ ] Reed switch: **tidak dipakai** (Q15=C). Uji mock `doorState=UNKNOWN` + `actuatorInferredDoorState`; jangan tandai sebagai sensor terverifikasi.
- [ ] Mechanical override/emergency access tersedia.
- [ ] Jika tidak ada lock-position sensor, status ditandai `UNVERIFIED`.

---

## 6. Definition of Done / gate keluar

- [ ] Firmware Arduino build & flash sesuai README.
- [ ] Spike library WSS Arduino lolos dengan TLS verified (Q13 default).
- [ ] ESP32 connect ke `wss://mqtt.wahidaziz.space:443/`.
- [ ] Publish status/telemetry dan subscribe command topic sendiri berhasil, termasuk calibration.
- [ ] FSM, `UNKNOWN` door state + `actuatorInferredDoorState`, keypad, HX711 20 kg lolos test mock + meja uji.
- [ ] Tidak ada OTP/secret di serial log.
- [ ] Gate fisik di atas ditandai lulus oleh implementer/owner, dengan catatan Q15=C: reed tidak dipakai, waiver Phase 4 masih tersendiri.
- [ ] Solenoid masih **mock** dalam alur backend Phase 3.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Pin conflict/boot strap | Pin map final + review sebelum flash |
| Library Arduino WSS tidak mendukung TLS verify | Spike Phase 2; ADR baru bila perlu (Arduino-as-IDF/fallback) |
| Flyback belum ada | Wajib tambah diode/TVS sebelum gate fisik & Phase 4 |
| Relay level mismatch | Driver 3.3 V compatible + uji polarity high/low |
| Solenoid panas | Duty cycle limit + uji durasi |
| Status solenoid salah dibaca pintu | `doorState=UNKNOWN`; pakai `actuatorInferredDoorState` + label perkiraan + waiver Q15=C |
| TLS gagal | CA bundle; tidak pakai insecure |
| Reset saat transaksi | Sync + `RECOVERY_REQUIRED`, bukan auto-unlock |
| OTP bocor via serial | Structured diagnostic + redaction test |

---

## 8. Rollback

Flash firmware versi sebelumnya/boot-safe minimal. Karena backend belum terintegrasi, rollback tidak kehilangan data transaksi. Jika gate fisik gagal, kembalikan actuator ke harness manual dan **jangan masuk Phase 4**.
