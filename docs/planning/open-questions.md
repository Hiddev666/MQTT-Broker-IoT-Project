# Open Questions — Jawaban & Keputusan Owner

| Metadata | Value |
|---|---|
| Tujuan | Mengunci asumsi sebelum firmware final dan deployment produksi |
| Sumber | PRD §28 + temuan audit + jawaban owner 18 Desember 2026 |
| Status | **Dijawab lengkap.** Q14/Q15 sudah dipilih; waiver Q15=C ditandatangani 20 Des 2026 |

---

## 1. Jawaban Q1–Q13

| ID | Jawaban owner | Keputusan planning | Dampak / phase |
|---|---|---|---|
| Q1 | ESP32 WROOM-32, Arduino, Arduino IDE | ADR-001 diubah dari ESP-IDF ke Arduino. Perlu spike library MQTT WSS yang mendukung TLS verify di Arduino. | Phase 0/2 |
| Q2 | Solenoid 12 V, power-to-unlock, relay high/low trigger, tanpa flyback, adaptor 12 V + buck 5 V | Power-to-unlock sesuai fail-secure. Flyback/TVS wajib ditambahkan sebelum gate fisik. Polarity via config. | Phase 2/4 |
| Q3 | Reed switch belum dipasang; untuk sementara tanpa reed | Tidak dipakai sebagai `DoorState`. Q15=C dipilih: solenoid hanya menghasilkan status inferensi. | Phase 2/4 |
| Q4 | Tidak ada sensor kunci; status pintu dari solenoid | Ditolak sebagai pemetaan `DoorState`. Disimpan sebagai `actuatorInferredDoorState`; `lockVerified=false`. | Phase 2/4/6 |
| Q5 | Load cell 20 kg, sudah terpasang, calibration factor `101.785` | `SCALE_CAPACITY_G=20000`, `HX711_CALIBRATION_FACTOR=101.785`. Kalibrasi via dashboard (Q12). | Phase 2/3/5 |
| Q6 | LCD 16x2 I2C | Modul `display` memakai LCD I2C; alamat dan pin masuk wiring doc. | Phase 2 |
| Q7 | Notifikasi owner + kirim OTP ke WhatsApp kurir | ADR-016. Purpose `OTP_COURIER` terpisah dari `DELIVERY_RECEIVED`. Sumber nomor → Q14 (terjawab). | Phase 3/5/6 |
| Q8 | Hostname benar; path `/`, bisa diubah | `MQTT_WS_PATH=/` sebagai config, bukan hardcode. | Phase 1/2 |
| Q9 | MVP 1 box | Seed `spb-001`; arsitektur tetap multi-device-ready. | Phase 0/1 |
| Q10 | Boleh rename + init git ke `https://github.com/Hiddev666/MQTT-Broker-IoT-Project.git` | Keputusan disetujui. Eksekusi git init/remote menjadi WP Phase 0 saat implementasi dimulai; **belum dijalankan selama planning**. | Phase 0 |
| Q11 | Setuju | ADR-007 dikonfirmasi: `Delivery` berhenti di `COMPLETED`; WA status di `Notification`. | Phase 3/5/6 |
| Q12 | Kalibrasi lewat web dashboard | ADR-017. Tare/kalibrasi via command bertanda tangan owner, bukan tombol B/C/D. | Phase 2/3/5 |
| Q13 | Default | CA bundle publik terverifikasi + NTP/CRT; `setInsecure` dilarang. | Phase 2 |

---

## 2. Konflik kritis Q3/Q4 — status akhir

Owner menyatakan status pintu ditentukan dari solenoid. Planning **tidak memetakan solenoid ke `DoorState`**, karena relay hanya membuktikan perintah/kondisi aktuator, bukan posisi pintu fisik. Detail di `03-critical-deviation-door-state.md`.

---

## 3. Jawaban lanjutan Q14/Q15

### Q14 — Sumber nomor WhatsApp kurir — **Terjawab**

**Jawaban owner:** Owner menginput nomor kurir di form Create OTP.

**Keputusan planning:**

- Field `courierWhatsappNumber` opsional di `POST /deliveries`.
- Validasi E.164 + konfirmasi UI sebelum submit.
- Jika kosong, OTP hanya tampil di dashboard.
- Jika pengiriman `OTP_COURIER` gagal, OTP tetap tersedia di dashboard.
- Nomor penuh tidak masuk log; audit cukup masked/hash.

**Status:** Confirmed. Phase 3 DTO & Phase 5 UI menggunakan keputusan ini.

---

### Q15 — Strategi status pintu tanpa reed switch — **Terjawab: C**

**Jawaban owner:** C — Solenoid dipakai sebagai indikator pintu.

**Keputusan planning dengan guardrail:**

1. Status solenoid disimpan sebagai **`actuatorInferredDoorState`** (`INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN`), **bukan** `DoorState`.
2. `doorState` tetap `UNKNOWN` karena tidak ada reed switch.
3. `lockVerified = false` karena tidak ada sensor posisi bolt.
4. Jika completion dijalankan dari inferensi solenoid, `CompletionSource = SOLENOID_INFERRED` dan teks notifikasi/UI harus menyebut **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**, bukan "pintu tertutup" atau "kunci terverifikasi".
5. AC-03/AC-05/AC-09 **tidak dapat ditandai lolos penuh** secara teknis; diperlukan waiver risiko tertulis.
6. Phase 4 tetap **blocked** sampai pernyataan penerimaan risiko ditandatangani. Template ada di `04-risk-acceptance-door-state.md`.

**Status:** Selected by owner; **pending written risk acceptance**. Lihat ADR-019 dan ADR-021.

---

## 4. Hal yang tidak lagi ditanyakan

- Nama package → `smart-package-box`.
- Git remote → `Hiddev666/MQTT-Broker-IoT-Project.git`.
- Status notifikasi → dipisah dari Delivery.
- Jumlah box → satu, `spb-001`.
- TLS → default aman.
- Kalibrasi → dashboard, bukan keypad.
- Notifikasi penerimaan → owner saja; OTP kurir → WhatsApp dengan nomor input owner.
- Status pintu → Q15=C dengan label inferensi dan waiver risiko.

---

## 5. Yang masih diperlukan

Tidak ada pertanyaan konfirmasi baru. Yang tersisa adalah **penerimaan risiko tertulis Q15=C** sebelum Phase 4 diizinkan berjalan. Jawaban akan dimasukkan ke `04-risk-acceptance-door-state.md`, ADR-019, dan ADR-021.
