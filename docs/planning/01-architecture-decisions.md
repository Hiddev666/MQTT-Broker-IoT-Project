# Architecture Decision Records (ADR) — Rencana Awal

| Metadata | Value |
|---|---|
| Status | Proposed / Confirmed / Done |
| Sumber | Audit `00-audit-repository.md` + `docs/PRD.md` |
| Aturan | Perubahan kontrak API/MQTT wajib menambah ADR baru dan migrasi terdokumentasi |

---

## AD-001 — Monorepo TypeScript ESM + firmware Arduino terpisah

- **Status:** Confirmed by owner (18 Des 2026)
- **Keputusan:** Root menjadi private workspace. Aplikasi Node.js berada di `apps/*` dan memakai TypeScript + ESM. Shared kontrak di `packages/contracts`. Firmware memakai **ESP32 WROOM-32 + Arduino IDE/Arduino framework** di `firmware/esp32`, dengan build system Arduino/PlatformIO yang terdokumentasi.
- **Alasan:** Jawaban Q1; PRD §8.3 dan §23; menghindari duplikasi enum/schema.
- **Risiko:** ESP-MQTT tidak tersedia langsung; library Arduino harus mendukung MQTT over WSS + TLS verify.
- **Mitigasi:** Spike Phase 2 untuk memvalidasi library WSS (mis. `espMqttClient`/alternatif). Jika tidak ada yang memenuhi, buat ADR baru untuk Arduino-as-ESP-IDF-component atau fallback tersetujui.
- **Phase:** 0/2

## AD-002 — Shared `contracts` sebagai sumber enum, topic, dan schema

- **Status:** Proposed
- **Keputusan:** `packages/contracts` mengekspor topic builder, `schemaVersion`, enum status/reason/state, Zod schema envelope, dan DTO API. API + worker wajib mengimpor, bukan menyalin.
- **Alasan:** PRD §10, §15, NFR-10.
- **Risiko:** Perubahan schema firmware tertinggal.
- **Mitigasi:** Contract test di Phase 0 dan compatibility check di Phase 3/4.
- **Phase:** 0

## AD-003 — Backend-authoritative dan fail-secure

- **Status:** Confirmed by PRD
- **Keputusan:** Hanya backend yang dapat memutuskan grant akses. ESP32 tidak pernah membuka kunci hanya karena OTP tampak benar atau karena koneksi tersambung.
- **Alasan:** PRD §0.1.10, §1.2, §14.5, AC-02/AC-09.
- **Risiko:** Latensi jaringan membuat validasi OTP terasa lambat.
- **Mitigasi:** Target NFR-06 < 5 detik; timeout dan feedback display yang jelas.
- **Phase:** 2–4

## AD-004 — Outbox pattern untuk command dan notifikasi

- **Status:** Proposed
- **Keputusan:** Perubahan status transaksi, pembuatan command, dan pembuatan notification record ditulis dalam transaksi DB yang sama. Publisher/worker mengirim dari outbox dengan retry dan expiry.
- **Alasan:** PRD §8.2C, §16.7, §17.3, §20 reliability table.
- **Risiko:** Command bisa terkirim setelah state berubah.
- **Mitigasi:** Validasi `expiresAt`, `commandId`, state, dan transaction binding sebelum publish/execute.
- **Phase:** 3, 6

## AD-005 — Idempotensi tiga lapis

- **Status:** Proposed
- **Keputusan:**
  - `messageId` unik di `DeviceEvent` (unique constraint).
  - `requestId` untuk OTP verify dan finish request.
  - `commandId` untuk command; firmware menyimpan processed command IDs dengan bounded cache.
- **Alasan:** QoS 1 at-least-once, PRD §10.9, NFR-05.
- **Risiko:** Cache firmware penuh/overflow.
- **Mitigasi:** Ring buffer + bounds + prioritas command terakhir per transaksi; tolak stale.
- **Phase:** 2, 3, 4

## AD-006 — Retained message hanya untuk availability

- **Status:** Confirmed by PRD
- **Keputusan:** `smartbox/v1/{deviceId}/status` (online/offline/LWT) boleh retained. Semua command, termasuk unlock/lock, **tidak retained**.
- **Alasan:** PRD §9.5, §19.1, §30.
- **Risiko:** Broker persistence menyimpan command lama.
- **Mitigasi:** Test negative: subscribe setelah restart broker tidak menerima command unlock lama.
- **Phase:** 1, 3

## AD-007 — Pemisahan status fisik delivery dan status notifikasi

- **Status:** Confirmed by owner (18 Des 2026, Q11)
- **Keputusan:** `Delivery.status` terminal di `COMPLETED`. Status `NOTIFICATION_PENDING/NOTIFIED` menjadi field turunan dari `Notification.status` untuk tampilan dashboard, bukan state fisik baru.
- **Alasan:** PRD §7.1 catatan + §16.5; mencegah dua sumber kebenaran.
- **Risiko:** UI lama mengharapkan enum state gabungan.
- **Mitigasi:** Endpoint menyediakan `effectiveStatus` untuk kompatibilitas.
- **Phase:** 3, 5, 6

## AD-008 — Lock command tidak sama dengan lock terverifikasi

- **Status:** Confirmed by owner (18 Des 2026, Q4)
- **Keputusan:** Simpan `lockActuatorState` terpisah dari `lockVerified`. Tidak ada sensor posisi bolt, sehingga `lockVerified` selalu `false` untuk MVP. `lockVerified = true` hanya jika sensor posisi bolt/microswitch tersedia dan lolos kalibrasi. Tanpa itu, notifikasi memakai kata "perintah penguncian dijalankan", bukan "terkunci fisik".
- **Alasan:** PRD §5 catatan penting, §10.7, §17.2, §29.
- **Risiko:** Owner mengira box sudah terkunci fisik.
- **Mitigasi:** Copy UI/pesan WA eksplisit; opsi tambah sensor lock di fase lanjutan.
- **Phase:** 2, 4, 6

## AD-009 — WSS via Cloudflare Tunnel dengan kredensial per device

- **Status:** Confirmed by owner (18 Des 2026, Q8)
- **Keputusan:** ESP32 → `wss://<host>:443/<path>` → Cloudflare Tunnel → Mosquitto listener WebSocket internal. TLS diverifikasi. Tidak ada Cloudflare Access browser-login di depan endpoint ESP32 untuk MVP. Username/password unik per device + ACL.
- **Keputusan tambahan (Q8):** hostname `mqtt.wahidaziz.space` dan `smartbox.wahidaziz.space` dipakai; `MQTT_WS_PATH=/` sebagai konfigurasi yang dapat diubah.
- **Alasan:** PRD §9, §19.1, AC-06; jawaban Q8.
- **Risiko:** Path WebSocket/upgrade mismatch; sertifikat tidak trusted di ESP32.
- **Mitigasi:** Uji WSS eksternal Phase 1; CA bundle masuk konfigurasi firmware Phase 2.
- **Phase:** 1, 2

## AD-010 — Baileys dipin, terisolasi, dan tidak membatalkan delivery

- **Status:** Proposed
- **Keputusan:** Versi exact dipin (minimal patched `7.2.2`; evaluasi `7.2.3`), tidak dari `master`. Auth state di named volume dengan permission ketat. Worker terpisah. Kegagalan WA hanya mengubah `Notification.status`.
- **Alasan:** PRD §17.3, §17.4, §31.
- **Risiko:** Protokol WhatsApp berubah/akun terpair ulang.
- **Mitigasi:** Backoff, single socket, QR hanya untuk owner login, retry manual, audit pairing.
- **Phase:** 6

## AD-011 — Recoverable tanpa auto-unlock dan tanpa auto-tare

- **Status:** Confirmed by PRD
- **Keputusan:** Saat reconnect/restart, firmware publish status + telemetry + sync request, lalu menunggu response backend. Boot GPIO aman dulu. Tare hanya eksplisit setelah akses valid dan box dipastikan kosong; tidak auto-tare setelah restart.
- **Alasan:** PRD §6.3, §6.4, §13.3, AC-09.
- **Risiko:** Transaksi aktif tertinggal setelah restart.
- **Mitigasi:** Sync state, metadata recovery lokal minimal, UI `RECOVERY_REQUIRED`.
- **Phase:** 2, 4

## AD-012 — Konfigurasi eksplisit, bukan hardcode tersembunyi

- **Status:** Confirmed by PRD
- **Keputusan:** Semua default sementara (OTP TTL, attempts, cooldown, unlock window, weight threshold, debounce, pin map) berada di `.env.example`/NVS/config file dengan nama jelas. Nilai sensitif hanya dari secret/environment.
- **Alasan:** PRD §0.1.8, §22.
- **Risiko:** Default tidak terdokumentasi saat hardware diuji.
- **Mitigasi:** Tabel default di README dan config schema validation saat startup.
- **Phase:** 0, 1, 2, 3

## AD-013 — Dashboard polling untuk MVP

- **Status:** Proposed
- **Keputusan:** Dashboard tidak terhubung langsung ke MQTT. Status diambil dari API via polling; SSE/WebSocket API hanya jika latensi polling tidak memenuhi NFR-07.
- **Alasan:** PRD §18.3, NFR-07.
- **Risiko:** Update status terasa lambat.
- **Mitigasi:** Polling 2–3 detik pada halaman aktif; evaluasi SSE di Phase 5 jika perlu.
- **Phase:** 5

## AD-014 — Gate fisik sebelum solenoid aktif

- **Status:** Confirmed by PRD
- **Keputusan:** Sebelum Phase 4, wajib lulus uji polarity relay, logic level 3.3 V, catu/daya solenoid, flyback, duty cycle, boot-safe output, reed switch debounce, dan emergency override.
- **Alasan:** PRD §12, §32; prioritas tertinggi adalah keamanan fisik.
- **Risiko:** Kunci macet, solenoid panas, atau pulse unlock saat boot.
- **Mitigasi:** Checklist tertanda tangan di `phase-2-firmware-foundation.md`; actuator mock di Phase 3.
- **Catatan owner 18 Des 2026:** Reed switch belum ada (Q3/Q4), sehingga sub-gate "reed switch terpasang" tidak dipakai. Q15=C dipilih dengan waiver; lihat `03-critical-deviation-door-state.md` dan `04-risk-acceptance-door-state.md`.
- **Phase:** 2 → 4

## AD-015 — Normalisasi metadata repository

- **Status:** Confirmed by owner (18 Des 2026, Q10)
- **Keputusan:** Path `D:\mqtt-broker` dipertahankan untuk sementara; `package.json.name` diubah ke `smart-package-box`; root menjadi private workspace. Git **disetujui** untuk diinisialisasi dengan remote `https://github.com/Hiddev666/MQTT-Broker-IoT-Project.git`, tetapi eksekusinya menjadi langkah pertama Phase 0 saat implementasi dimulai.
- **Alasan:** Temuan audit §3.1–3.2.
- **Risiko:** Perubahan nama membingungkan tooling lama.
- **Mitigasi:** Catat di README dan ADR; tidak mengubah path tanpa konfirmasi.
- **Phase:** 0

---

## AD-016 — OTP kurir via WhatsApp (perubahan scope)

- **Status:** Confirmed by owner (18 Des 2026, Q7/Q14) — nomor kurir diinput owner di form Create OTP
- **Keputusan:** Selain notifikasi `DELIVERY_RECEIVED` ke owner, sistem mengirim OTP ke WhatsApp kurir dengan purpose `OTP_COURIER`. OTP plaintext tidak boleh masuk log/DeviceEvent; nomor kurir menjadi data transaksi yang disanitasi di audit.
- **Alasan:** Permintaan owner; PRD awal mengasumsikan OTP disampaikan manual, sehingga ini adalah perubahan kontrak API/notification.
- **Risiko:** OTP bocor ke nomor salah; Baileys non-resmi; PII nomor kurir; user mengira WA = kanal resmi.
- **Mitigasi:** Validasi nomor E.164, konfirmasi UI, purpose terpisah, rate limit, audit tanpa OTP, opsi fallback tampil di dashboard bila pengiriman gagal. Outbox `OTP_COURIER` menyimpan OTP hanya sebagai ciphertext dengan secret terpisah dan TTL pendek; plaintext hanya ada di memory saat generate/kirim dan tidak pernah masuk log, `DeviceEvent`, atau audit.
- **Phase:** 3/5/6

## AD-017 — Kalibrasi/tare melalui dashboard

- **Status:** Confirmed by owner (18 Des 2026, Q12)
- **Keputusan:** Tidak ada mode maintenance via tombol B/C/D. Tare/kalibrasi dilakukan oleh owner lewat dashboard sebagai command bertanda tangan (`commandId`, expiry, `requestId`), dengan konfirmasi eksplisit bahwa box kosong. Tombol B/C/D tetap reserved/no-op.
- **Alasan:** Kemudahan operasional owner; menghindari akses kurir ke kalibrasi.
- **Risiko:** Tare saat paket masih di box → berat final salah; command stale dieksekusi.
- **Mitigasi:** Hanya saat tidak ada transaksi aktif; wajib `scaleState READY` stabil; audit log; expiry; firmware validasi state.
- **Phase:** 2/3/5

## AD-018 — Catu daya & proteksi solenoid

- **Status:** Confirmed by owner (18 Des 2026, Q2) — **flyback/TVS masih wajib ditambahkan**
- **Keputusan:** Solenoid 12 V power-to-unlock, relay high/low trigger dapat dikonfigurasi, adaptor 12 V terpisah untuk solenoid dan buck 12→5 V untuk ESP32. Ground bersama. Sebelum gate fisik, tambahkan diode/TVS yang sesuai pada coil.
- **Alasan:** Jawaban Q2; power-to-unlock mendukung fail-secure.
- **Risiko:** Tidak ada flyback → spike balik merusak relay/ESP32; buck underpower saat relay switching.
- **Mitigasi:** Review skema, uji duty cycle, common ground, pin trigger teruji, checklist gate fisik.
- **Phase:** 2/4

## AD-019 — Status pintu tanpa reed switch

- **Status:** **Accepted with risk** — Q15=C dipilih 18 Des 2026; waiver ditandatangani 20 Des 2026
- **Keputusan:** Solenoid tidak dipetakan ke `DoorState`. Tanpa reed, `doorState=UNKNOWN`; status solenoid menjadi `actuatorInferredDoorState`. Completion dari inferensi memakai `CompletionSource.SOLENOID_INFERRED` hanya setelah waiver ditandatangani. Opsi/detail di `03-critical-deviation-door-state.md` dan `04-risk-acceptance-door-state.md`.
- **Alasan:** Jawaban Q3/Q4/Q15; owner memilih solenoid sebagai indikator dengan risiko false-positive.
- **Risiko:** AC-03/AC-05/AC-09 tidak dapat dicapai penuh; notifikasi palsu bila label diabaikan.
- **Mitigasi:** Waiver tertulis, label "perkiraan" di UI/WA, `lockVerified=false`, flyback wajib, rencana migrasi ke reed.
- **Phase:** 2/4/5/6/7

## AD-020 — Git remote & identitas proyek

- **Status:** Confirmed by owner (18 Des 2026, Q10)
- **Keputusan:** `package.json.name = smart-package-box`; git diinisialisasi dengan remote `https://github.com/Hiddev666/MQTT-Broker-IoT-Project.git`. Eksekusi dilakukan pada Phase 0 setelah owner memberi go-ahead implementasi.
- **Alasan:** Jawaban Q10; identitas produk dan jejak perubahan.
- **Risiko:** Remote sudah punya riwayat/branch lain; credentials git.
- **Mitigasi:** Cek status remote sebelum init, gunakan branch `main` atau konvensi owner, jangan commit secret.
- **Phase:** 0

---

## AD-021 — Status pintu inferensi solenoid (Q15=C)

- **Status:** **Accepted with risk** — selected 18 Des 2026; waiver ditandatangani 20 Des 2026
- **Keputusan:** Tambah `actuatorInferredDoorState` (`INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN`), topic `events/actuator/inferred-state`, dan `CompletionSource.SOLENOID_INFERRED`. Field ini adalah **indikasi**, bukan `DoorState`; `doorState` tetap `UNKNOWN` dan `lockVerified=false`. UI/WA wajib menyebut **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
- **Alasan:** Owner memilih opsi C pada Q15 meskipun sudah direkomendasikan pasang reed switch.
- **Risiko:** False-positive completion saat pintu renggang; AC-03/AC-05/AC-09 tidak lolos penuh; salah interpretasi sebagai kunci terverifikasi.
- **Mitigasi:** Waiver sudah ditandatangani; `Q15_RISK_ACCEPTED=true` via `.env.example`; label eksplisit; audit `completionSource`; flyback + boot-safe wajib sebelum Phase 4; rencana migrasi ke reed (ADR-019 Opsi A).
- **Phase:** 2, 3, 4, 5, 6, 7
