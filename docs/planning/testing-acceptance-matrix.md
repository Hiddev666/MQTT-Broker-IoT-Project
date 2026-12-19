# Testing & Acceptance Matrix — Rencana

| Metadata | Value |
|---|---|
| Tujuan | Memetakan requirement PRD → fase → test → acceptance criteria |
| Sumber | PRD §21, §25, §26 |
| Status | Rencana; belum ada test yang dijalankan. Update 20 Des 2026: Q1–Q15 dijawab; waiver Q15=C ditandatangani; AC-03/AC-05/AC-09 waived-with-risk |

---

## 1. Traceability AC MVP

| AC | Kriteria utama | Fase | Bukti/test |
|---|---|---|---|
| AC-01 Generate OTP | Login, pilih device, OTP sekali tampil, hash, expiry, attempts, OTP kurir terenkripsi | 3, 5, 6 | Unit OTP + API integration + UI refresh + WA outbox test |
| AC-02 OTP validation | ESP32 kirim via WSS; tolak salah/expired/used/mismatch; single-use | 1, 2, 3 | MQTT integration + negative OTP scenario |
| AC-03 Door access | Command valid & belum expired; `UNKNOWN` tanpa reed; boot aman; flyback | 2, 4, 7 | FSM test + hardware power-cycle + stale command + gate fisik |
| AC-04 Weighing | Load cell 20 kg/factor `101.785`; tare via dashboard; stabil & non-overload | 2, 3, 4, 5 | HX711 unit + beban uji + calibration command test |
| AC-05 Finish & lock | Finish divalidasi; Q15=C pakai `SOLENOID_INFERRED` + label perkiraan; `doorState=UNKNOWN`, `lockVerified=false`; AC waived-with-risk | 4, 5 | End-to-end fisik + payload completion/audit assert + waiver |
| AC-06 MQTT WSS | ESP32 external WSS; TLS verify; anonymous off; ACL; 1883 private | 1, 2 | External WSS test + negative ACL + config review |
| AC-07 Persistence | Transaksi/event di Postgres; dashboard tampil; restart aman | 3, 4, 5 | DB transaction test + restart container test |
| AC-08 WhatsApp | `OTP_COURIER` + `DELIVERY_RECEIVED`; terkirim; gagal tidak batalkan; dedup `(deliveryId,purpose)`; plaintext OTP tidak di log | 3, 5, 6 | Worker offline/online + duplicate completion + redaction test |
| AC-09 Failure safety | Tidak unlock tanpa grant; stale/duplicate aman; power cycle; sensor error | 2, 4, 7 | Failure injection matrix |

---

## 2. NFR coverage

| NFR | Target | Fase | Verifikasi |
|---|---|---|---|
| NFR-01 HTTPS/WSS publik | 1, 3, 5 | TLS check tunnel + dashboard |
| NFR-02 anonymous MQTT off | 1 | Negative mosquitto connect |
| NFR-03 OTP tidak plaintext | 3, 5, 6, 7 | Log/DB/API/outbox scan + redaction test; ciphertext OTP kurir |
| NFR-04 fail-secure | 2, 3, 4, 7 | Network down scenario |
| NFR-05 idempotent | 3, 4, 6 | Duplicate messageId/completion test |
| NFR-06 OTP latency < 5 s | 3 | Measured integration test normal network |
| NFR-07 dashboard update < 5 s | 5 | Polling timing test |
| NFR-08 reconnect backoff | 1, 2, 3 | Broker restart scenario |
| NFR-09 persistence | 3, 4, 6, 7 | Restart + backup/restore |
| NFR-10 versioned schema | 0, 2, 3 | Unknown schemaVersion reject test |
| NFR-11 observability | 1, 3, 6, 7 | Structured log audit |
| NFR-12 multi-device ready | 0, 1, 3 | ACL device A/B + topic builder test |
| NFR-13 keypad usability | 2, 4 | Hardware keypad script |
| NFR-14 restart aman | 2, 4, 7 | Power cycle matrix |

---

## 3. Test pyramid per phase

| Phase | Unit | Integration | Hardware/E2E |
|---|---|---|---|
| 0 | Schema/topic/enum/redaction | Contract import check | — |
| 1 | Config parse | Mosquitto TCP/WSS + ACL | External WSS |
| 2 | FSM/`UNKNOWN` door/command mock | Arduino WSS spike + MQTT connect/subscribe | Keypad, LCD, relay+flyback, HX711 20 kg, power cycle |
| 3 | OTP/state/idempotency/calibration | Supertest + MQTT worker + encrypted outbox | Mock actuator loop |
| 4 | Transition final/Q15=C | Finish/complete + manual-complete fallback + inferred-state handlers | Transaksi fisik penuh sesuai waiver Q15=C |
| 5 | UI state/countdown/courier/calibration | API client + ownership | Browser manual |
| 6 | Retry/dedup/template dua purpose | Outbox claim `(deliveryId,purpose)` | Pairing + offline/online |
| 7 | Regression | Full stack restart | 15 skenario PRD §25.5 |

---

## 4. 15 skenario E2E hardware (PRD §25.5)

| # | Skenario | Fase | Gate termasuk |
|---|---|---|---|
| 1 | Transaksi normal, OTP benar, berat valid | 4 | Phase 4/7; waiver aktif, menunggu Phase 0–3 + gate fisik Phase 2 |
| 2 | OTP salah | 3/4 | Tetap terkunci |
| 3 | OTP kedaluwarsa | 3/4 | Tolak + minta baru |
| 4 | OTP dipakai dua kali | 3/4 | Satu grant saja |
| 5 | Percobaan melebihi batas | 3/4 | `LOCKED_OUT` + cooldown |
| 6 | MQTT/WSS offline saat OTP dimasukkan | 2/3/4 | Fail closed |
| 7 | Door sensor terbuka saat finish | 4 | Tanpa reed: `doorState=UNKNOWN`; finish dinilai dari berat, bukan sensor pintu |
| 8 | Pintu tidak tertutup sampai timeout | 4 | Q15=C: tidak `INFERRED_CLOSED` → tidak complete; alert/recovery |
| 9 | HX711 unstable/disconnected | 2/4 | Berat invalid |
| 10 | Relay/solenoid gagal merespons | 2/4 | Actuator error |
| 11 | ESP32 restart saat transaksi | 2/4/7 | Sync, bukan auto-unlock |
| 12 | Mosquitto/API restart saat transaksi | 3/4/7 | Outbox + reconnect |
| 13 | WA worker offline saat selesai lalu pulih | 6/7 | Delivery tetap COMPLETED |
| 14 | MQTT completion duplikat | 3/4/6 | Satu delivery + satu notifikasi |
| 15 | Dashboard refresh setelah OTP dibuat | 5 | OTP tidak tampil lagi |

### Tambahan akibat jawaban owner (Q7/Q12/Q15)

| # | Skenario tambahan | Fase | Gate termasuk |
|---|---|---|---|
| 16 | `OTP_COURIER` terkirim ke nomor transaksi; log tidak memuat OTP | 3, 5, 6 | Q14 sumber nomor |
| 17 | WA kurir gagal → OTP tetap tampil di dashboard; delivery tidak berubah | 5, 6 | Fallback owner |
| 18 | Tare/kalibrasi via dashboard ditolak saat transaksi aktif | 2, 3, 5 | ADR-017 |
| 19 | Tanpa reed → `doorState=UNKNOWN`, `actuatorInferredDoorState` berlabel perkiraan, tidak ada klaim `lockVerified` | 2, 4, 5, 7 | Q15=C |
| 20 | Flyback/TVS terpasang; boot/reset berulang tanpa pulse unlock | 2, 4, 7 | ADR-018 |
| 21 | Manual admin completion sebagai fallback menghasilkan audit + teks WA "dikonfirmasi manual" | 4, 5, 6 | Bukan jalur normal Q15=C |
| 22 | `SOLENOID_INFERRED` ditolak sebelum `Q15_RISK_ACCEPTED=true` | 3, 4, 6 | Gate waiver |
| 23 | Teks WA/UI Q15=C memakai "diperkirakan tertutup dari status solenoid (tanpa sensor)" | 4, 5, 6 | Guardrail ADR-021 |

---

## 5. Aturan bukti test

- Setiap test harus mencatat: ID requirement/AC, tanggal, environment, hasil, dan artifact log ringkas.
- Log bukti tidak boleh memuat OTP/secret. Jika perlu merekam payload OTP, gunakan dummy yang jelas dan bukan payload produksi.
- Test gagal = gate phase belum lulus; jangan lanjut ke fase berikutnya.
- Untuk test fisik, sertakan checklist gate Phase 2 dan status emergency override.

---

## 6. Status saat ini

Test Phase 0 kontrak sudah dijalankan dan lulus melalui `pnpm verify`. Phase 1 berstatus **siap deploy**: uji internal broker, ACL (positive/negative berbasis pengiriman aktual), retained command, anonymous/wrong password, dan WebSocket internal lolos; AC-06/NFR-01 belum ditandai lolos sampai WSS publik diuji setelah owner membuat tunnel/route Cloudflare. Skenario fisik Phase 4 menunggu Phase 0–3 dan gate fisik Phase 2; waiver sudah ditandatangani 20 Des 2026 dan `Q15_RISK_ACCEPTED=true` di `.env.example`. AC-03/AC-05/AC-09 tidak ditandai lolos penuh; statusnya **waived dengan risiko**.
