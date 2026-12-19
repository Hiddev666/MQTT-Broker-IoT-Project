# Penerimaan Risiko — Status Pintu dari Solenoid (Q15=C)

| Metadata | Value |
|---|---|
| Status | **Disetujui owner — Wahid Abdul Aziz, 20 Desember 2026; `Q15_RISK_ACCEPTED=true`** |
| Terkait | Q3/Q4/Q15 di `open-questions.md`, ADR-019, ADR-021, `03-critical-deviation-door-state.md` |
| Dampak | Mengunci izin masuk Phase 4 dan klaim AC-03/AC-05/AC-09 |

---

## 1. Fakta yang disetujui owner

- Reed switch **tidak dipasang**.
- Tidak ada microswitch/sensor posisi bolt.
- Status pintu akan **diperkirakan** dari kondisi solenoid/relay (Q15=C).
- Solenoid 12 V power-to-unlock, relay high/low trigger, dan **flyback/TVS belum ada** pada kondisi awal.

---

## 2. Risiko yang diterima

| Risiko | Penjelasan |
|---|---|
| False-positive "pintu tertutup" | Relay pada posisi lock tidak membuktikan pintu/bolt benar-benar tertutup. |
| False-positive "paket masuk" | Berat stabil bisa terdeteksi tanpa pintu benar-benar aman; completion bisa terjadi saat pintu renggang. |
| Tidak ada bukti kunci fisik | `lockVerified` tetap `false`; notifikasi tidak boleh menyatakan kunci terverifikasi. |
| AC tidak penuh | AC-03/AC-05/AC-09 tidak dapat ditandai lolos penuh tanpa sensor; perlu waiver ini. |

---

## 3. Guardrail yang tetap berlaku (tidak bisa dihapus)

1. `doorState` tetap `UNKNOWN` di payload/DB.
2. Status solenoid hanya disimpan sebagai `actuatorInferredDoorState` (`INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN`).
3. `lockVerified = false` selama tidak ada sensor posisi bolt.
4. UI dan WhatsApp wajib memakai frase **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
5. Dilarang memakai frase "pintu tertutup", "terkunci fisik", atau "kunci terverifikasi".
6. Flyback/TVS **wajib dipasang** dan boot-safe diuji sebelum Phase 4.
7. Emergency override fisik tetap wajib tersedia.
8. Jika false-positive terjadi, owner menghentikan alur otomatis dan migrasi ke Opsi A (pasang reed switch) menjadi prioritas.
9. Completion dari inferensi hanya memakai `CompletionSource.SOLENOID_INFERRED` setelah dokumen ini ditandatangani dan `Q15_RISK_ACCEPTED=true`; `MANUAL_ADMIN` tetap fallback, `DEVICE_EVENT` menunggu reed.

---

## 4. Pernyataan penerimaan

Saya sebagai project owner menyetujui penggunaan status solenoid sebagai **indikator perkiraan** pintu dengan risiko di atas. Saya memahami bahwa sistem **tidak memiliki bukti sensor pintu atau kunci**, dan AC-03/AC-05/AC-09 ditandai **waived dengan risiko**, bukan lolos penuh.

- Nama owner: Wahid Abdul Aziz
- Tanggal efektif: 20 Desember 2026
- Tanda tangan / konfirmasi tertulis: Disetujui

Waiver ini aktif sejak tanggal efektif di atas. Flag `Q15_RISK_ACCEPTED` tetap didefinisikan aman sebagai `false` di schema kontrak bila environment tidak menyediakan nilai; `.env.example` Phase 0 menetapkan `true` secara eksplisit sesuai penerimaan ini.

---

## 5. Rencana migrasi ke Opsi A

- [ ] Pasang reed switch/door contact pada enclosure.
- [ ] Aktifkan `events/door/state` dengan debounce 50–100 ms.
- [ ] Ubah completion source dari `SOLENOID_INFERRED` ke `DEVICE_EVENT`.
- [ ] Ulangi 15 skenario E2E + tambahan Q7/Q12/Q15.
- [ ] Tutup waiver ini dan tandai AC-03/AC-05/AC-09 lolos penuh.

---

## 6. Pencatatan

Setelah ditandatangani, isi ringkasnya (tanpa data sensitif) dipindahkan ke:

- `01-architecture-decisions.md` → ADR-019/ADR-021 status menjadi `Accepted with risk`.
- `README.md` → status Phase 4 gate.
- `testing-acceptance-matrix.md` → catatan AC waiver.
