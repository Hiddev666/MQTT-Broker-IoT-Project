# Phase 4 — Physical Delivery Flow

| Metadata | Value |
|---|---|
| Fokus | Integrasi grant → solenoid → inferensi status → timbangan → finish → lock → completion |
| Gate masuk | Q14 terjawab; Q15=C dipilih; **`04-risk-acceptance-door-state.md` ditandatangani** dan `Q15_RISK_ACCEPTED=true`; gate fisik Phase 2 lulus (flyback/TVS wajib); Phase 3 lolos |
| Gate keluar | Satu transaksi fisik selesai dengan `CompletionSource.SOLENOID_INFERRED`, label **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**, `doorState=UNKNOWN`, `lockVerified=false`, dan status tersimpan sekali |
| Status | **Rencana — waiver Q15=C ditandatangani 20 Des 2026; menunggu Phase 0–3 + gate fisik Phase 2** |
| Requirement | PRD §6.1, §6.3, §6.4, §7, §12, §13, §17.1, §25.5, AC-03/04/05/09 |

---

## 1. Tujuan

Menghubungkan keputusan backend ke dunia fisik dengan aman. Ini adalah fase pertama solenoid boleh dipicu oleh alur transaksi, dan hanya setelah semua interlock keamanan lolos serta penerimaan risiko Q15=C berlaku.

> **Waiver aktif:** owner memilih Q15=C (solenoid sebagai indikator) tanpa reed switch dan tanpa sensor bolt, lalu menandatangani penerimaan risiko pada 20 Des 2026. Planning **tidak memetakan solenoid ke `DoorState`**. `doorState` tetap `UNKNOWN`, status solenoid hanya menjadi `actuatorInferredDoorState`, dan `lockVerified=false`. Phase 4 tetap menunggu Phase 0–3 dan gate fisik Phase 2 (flyback/TVS + boot-safe). Lihat `03-critical-deviation-door-state.md` dan `04-risk-acceptance-door-state.md`.

---

## 2. Ruang lingkup

### Termasuk

- Eksekusi command `UNLOCK` nyata hanya setelah validasi backend penuh; solenoid bukan sensor pintu.
- Event `events/door/state` **tidak aktif**; `doorState` selalu `UNKNOWN` tanpa reed.
- Event `events/actuator/inferred-state` (Q15=C/ADR-021) membawa `actuatorInferredDoorState` (`INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN`) sebagai **indikasi**, bukan bukti pintu.
- Tare/kalibrasi via dashboard saat device idle (ADR-017); **tidak ada auto-tare** saat restart atau setelah unlock.
- Pembacaan berat stabil 20 kg/factor `101.785` + finish request; finish request tidak otomatis menulis `COMPLETED` sebelum validasi completion Q15=C lolos.
- Finish result accept/reject dari backend dengan idempotensi `requestId`.
- Setelah finish diterima: lock command dijalankan; `actuatorInferredDoorState=INFERRED_CLOSED` hanya setelah perintah LOCK diterapkan, bukan karena sensor membaca pintu.
- Completion dengan `CompletionSource.SOLENOID_INFERRED` hanya jika `Q15_RISK_ACCEPTED=true`; `CompletionSource.MANUAL_ADMIN` tetap tersedia sebagai fallback recovery owner; `CompletionSource.DEVICE_EVENT` hanya dipakai setelah migrasi ke reed switch.
- Backend transaction: completion + Delivery update + Notification `DELIVERY_RECEIVED` outbox dalam satu transaksi.
- Timeout dan recovery: unlock timeout, door-close timeout, inferensi fault, restart, reconnect.
- Teks notifikasi/UI wajib memakai **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.

### Tidak termasuk

- Pemetaan relay/solenoid ke `DoorState.OPEN`/`CLOSED`.
- Klaim `lockVerified=true` tanpa sensor posisi bolt.
- Pengiriman WhatsApp (Phase 6).
- UI dashboard (Phase 5).
- Auto-close motor (out of scope).
- Remote unlock dashboard (out of scope).
- Reed switch fisik (rencana migrasi ada di `04-risk-acceptance-door-state.md`).

---

## 3. Urutan kerja rencana

### WP4.1 — Aktifkan actuator dengan interlock

1. Firmware menerima `commands/access/grant` valid via `wss://mqtt.wahidaziz.space:443/` → `UNLOCKING`.
2. `lock_controller.unlock()` hanya dipanggil jika:
   - device state `OTP_VERIFYING` dan `transactionId` cocok;
   - `commandId` belum diproses dan `expiresAt` belum lewat;
   - relay polarity/duty cycle sesuai config dan flyback/TVS terpasang;
   - `Q15_RISK_ACCEPTED=true` untuk eksekusi fisik Phase 4;
   - emergency override masih berfungsi.
3. Publish `events/access/ack`.
4. Setelah relay UNLOCK diterapkan, publish `events/actuator/inferred-state` dengan `actuatorInferredDoorState=INFERRED_OPEN`. Ini indikasi, bukan `DoorState`.
5. Masuk `WAITING_DOOR_OPEN`. Karena tidak ada reed, gunakan activity/keypad dan berat stabil sebagai kondisi operasional, **bukan** klaim pintu terbuka.
6. Jika tidak ada aktivitas sampai `UNLOCK_WINDOW_SEC`:
   - jangan klaim `CLOSED`;
   - masuk `RECOVERY_REQUIRED` atau kirim event timeout valid agar backend transisi `ACCESS_TIMEOUT`;
   - jangan mengirim completion.

**Output:** command sah → satu aksi fisik; command stale/duplikat → tidak ada aksi kedua.

### WP4.2 — Door open & tare (tanpa reed)

1. `doorState` tetap `UNKNOWN`; `events/door/state` tidak dipublish.
2. `PACKAGE_LOADING` masuk setelah alur operasional owner/kurir berjalan, bukan dari sensor pintu.
3. Tare HX711 wajib sudah dilakukan lewat dashboard saat idle dan device tidak sedang transaksi (ADR-017).
4. Firmware **tidak auto-tare** saat boot, reconnect, atau setelah unlock.
5. Jika tare gagal/unstable:
   - kirim scale health fault;
   - tampilkan "Periksa sensor";
   - jangan mengklaim berat valid.

**Output:** berat awal bersih dan dapat diaudit tanpa klaim sensor pintu.

### WP4.3 — Finish request

1. Tombol `A` di `PACKAGE_LOADING` → `FINISH_CHECK`.
2. Cek lokal:
   - transaksi aktif;
   - `scaleState=READY`;
   - `weightStable=true` minimal `WEIGHT_STABLE_MS`;
   - `weightGrams > MIN_PACKAGE_WEIGHT_G`;
   - tidak overload;
   - `actuatorInferredDoorState` dicatat sebagai advisory; `doorState` tetap `UNKNOWN`.
3. Kirim `delivery.finish.request` dengan `requestId`, weight, stability, `doorState`, `actuatorInferredDoorState`, `scaleState`, overload.
4. Backend memvalidasi state dan aturan transisi; duplikat `requestId` → no-op.
5. Jika diterima → `commands/delivery/finish-result` accept; backend `FINISH_REQUESTED → WAITING_DOOR_CLOSE`.
6. Jika ditolak → firmware kembali `PACKAGE_LOADING`, tampilkan instruksi, transaksi tidak complete.

**Output:** finish request valid atau ditolak tanpa efek samping ganda.

### WP4.4 — Lock & inferensi tertutup

1. Firmware tampilkan instruksi "Tutup pintu".
2. Setelah finish request diterima, jalankan `lock()` sesuai polarity config. Ini adalah aksi aktuator, bukan bukti sensor.
3. Setelah relay LOCK diterapkan:
   - `lockActuatorState=LOCK_COMMAND_APPLIED`;
   - publish `events/actuator/inferred-state` dengan `actuatorInferredDoorState=INFERRED_CLOSED`;
   - `doorState` tetap `UNKNOWN`;
   - `lockVerified` tetap `false` karena tidak ada sensor posisi bolt (Q4/ADR-008).
4. Jika relay/actuator fault → kirim actuator error, jangan kirim completion.
5. Jika `Q15_RISK_ACCEPTED=false` → jangan jalankan jalur completion inferensi; transaksi menunggu recovery/waiver.

**Output:** tidak ada klaim kunci fisik atau pintu tertutup tanpa bukti sensor.

### WP4.5 — Completion event & DB transaction

Jalur Q15=C — payload `delivery.completed` mengikuti PRD §10.7 dengan tambahan Q15=C. Backend:

1. Validasi schema + `messageId` unique.
2. Validasi device, transaksi, state `WAITING_DOOR_CLOSE`, dan `Q15_RISK_ACCEPTED=true`.
3. Validasi `actuatorInferredDoorState=INFERRED_CLOSED`; `doorState` harus tetap `UNKNOWN`; `lockVerified=false`.
4. Simpan final weight, stability, `actuatorInferredDoorStateAtCompletion`, actuator state, dan `completionSource=SOLENOID_INFERRED`.
5. Transisi `COMPLETED` dalam transaksi DB.
6. Buat `Notification` `PENDING` purpose `DELIVERY_RECEIVED` dalam transaksi yang sama dengan teks **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
7. Duplicate `messageId` → no-op; tidak membuat notifikasi kedua.

Fallback recovery — endpoint owner `/deliveries/:id/manual-complete`:

1. Owner login + centang konfirmasi paket terverifikasi manual.
2. Simpan `completionSource=MANUAL_ADMIN`, `doorStateAtCompletion=UNKNOWN`, `lockVerified=false`.
3. Audit actor + alasan; notifikasi memakai teks "dikonfirmasi manual", bukan "pintu tertutup".

Setelah migrasi reed di masa depan, `CompletionSource.DEVICE_EVENT` baru boleh dipakai jika `events/door/state` benar-benar tersedia dan `CLOSED` stabil.

**Output:** fakta paket masuk tersimpan sekali dengan sumber completion yang jujur (AC-04/07; AC-03/05/09 waived dengan risiko).

### WP4.6 — Recovery & disconnect

- MQTT putus sebelum verify → tidak unlock.
- Putus saat transaksi aktif → tidak unlock tambahan; lock hanya setelah finish diterima dan aturan Q15=C terpenuhi; `doorState` tetap `UNKNOWN`.
- Reconnect → publish status + telemetry + `sync/request`; firmware menunggu `sync/response` sebelum melanjutkan.
- Command lama/stale ditolak.
- ESP32 restart saat transaksi aktif → `RECOVERY_REQUIRED`, sync, **tidak auto-unlock**, **tidak auto-tare**.
- Backend/Postgres restart → outbox menjaga command/notification pending.
- Jika waiver dicabut/`Q15_RISK_ACCEPTED=false` → matikan jalur fisik dan completion inferensi; gunakan fallback owner/mechanical override.

---

## 4. File/direktori yang akan dibuat/diperbarui saat implementasi

```text
apps/api/src/modules/deliveries/       (state transition final + completion handler)
apps/mqtt-worker/src/handlers/         (finish/complete + inferred-state handlers)
firmware/esp32/components/app_state/
firmware/esp32/components/lock_controller/
firmware/esp32/components/actuator_inference/
firmware/esp32/components/load_cell/
docs/hardware-wiring.md                (final)
docs/testing.md                        (skenario fisik + waiver Q15=C)
```

---

## 5. Verifikasi & test

| Skenario | Ekspektasi |
|---|---|
| Normal transaksi fisik Q15=C | OTP benar → unlock → `INFERRED_OPEN` → tare dashboard → berat stabil → finish → lock → `INFERRED_CLOSED` → `SOLENOID_INFERRED`; teks "diperkirakan tertutup dari status solenoid (tanpa sensor)" |
| Gate fisik Phase 2 belum lulus | Tidak ada eksekusi fisik; `FLYBACK_INSTALLED` harus `true` dan boot-safe diuji |
| OTP salah/expired/used | Tidak ada unlock |
| Tanpa reed | `doorState=UNKNOWN`; tidak ada event `CLOSED`; tidak ada `lockVerified=true` |
| Inferensi solenoid salah | Tetap `UNKNOWN`; completion dicatat dengan `SOLENOID_INFERRED` + audit; risiko waived |
| Finish request invalid/duplicate | Ditolak/no-op; tidak complete dua kali |
| HX711 unstable/disconnect/overload | Berat tidak valid; tidak complete |
| Relay/solenoid fault | Actuator error; tidak kirim completion |
| Command stale/duplicate | Tidak ada aksi actuator kedua |
| MQTT putus di tiap state | Fail-secure; reconnect + sync |
| ESP32 restart saat transaksi | Recovery, bukan auto-unlock/auto-tare |
| Completion duplikat | Satu Delivery + satu Notification |
| Power loss idle/door-open/waiting-close | Tidak ada pulse unlock; status aman |
| Flyback/TVS belum terpasang | Gate fisik gagal; **jangan masuk Phase 4** |
| Manual admin completion | Hanya owner login; audit; teks WA "dikonfirmasi manual" |
| Migrasi reed di masa depan | `CompletionSource.DEVICE_EVENT` hanya dengan `CLOSED` stabil; ulangi E2E |

Tool: log firmware + MQTT inspector + DB query + checklist hardware + bukti waiver.

---

## 6. Definition of Done / gate keluar

- [ ] Q14/Q15 terjawab dan `04-risk-acceptance-door-state.md` ditandatangani.
- [ ] `Q15_RISK_ACCEPTED=true` hanya setelah waiver; tidak diaktifkan diam-diam.
- [ ] Gate fisik Phase 2 masih berlaku, flyback/TVS terpasang, dan boot-safe diuji.
- [ ] Satu transaksi nyata selesai dengan berat stabil, `actuatorInferredDoorState=INFERRED_CLOSED`, dan teks perkiraan.
- [ ] `doorState=UNKNOWN` dan `lockVerified=false` di payload/DB/UI.
- [ ] `CompletionSource.SOLENOID_INFERRED` tercatat; `MANUAL_ADMIN` hanya fallback; `DEVICE_EVENT` tidak dipakai.
- [ ] Notification outbox dibuat tepat sekali.
- [ ] Semua negative scenario di atas lolos.
- [ ] Tidak ada OTP/secret di log.
- [ ] Prosedur emergency override terdokumentasi.
- [ ] AC-03/AC-05/AC-09 ditandai **waived dengan risiko**, bukan lolos penuh.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Solenoid dipetakan sebagai sensor pintu | Dilarang; `doorState=UNKNOWN`; pakai `actuatorInferredDoorState` + label perkiraan |
| Solenoid tidak benar-benar mengunci | `lockVerified=false`; teks "diperkirakan tertutup dari status solenoid (tanpa sensor)"; waiver tertulis |
| False-positive completion saat pintu renggang | Waiver, audit `completionSource`, rencana migrasi ke reed, penghentian alur otomatis bila insiden |
| Flyback/TVS belum ada | Spike balik merusak ESP32/relay; gate fisik gagal |
| Pintu macet saat lock | Actuator fault; jangan paksa/klaim completion |
| Berat naik karena paket belum stabil | Stability window + finish reject |
| Duplicate completion | Unique `messageId` + `requestId` + transition guard |
| Restart dengan paket di dalam | Sync + no auto-unlock + no auto-tare |

---

## 8. Rollback

Matikan alur actuator dan set `Q15_RISK_ACCEPTED=false`, kembalikan ke mock, tandai transaksi uji sebagai `FAILED`/administrative sesuai kebijakan, dan gunakan mechanical override untuk membuka box. Backup DB sebelum uji fisik disarankan.
