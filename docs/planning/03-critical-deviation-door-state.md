# Deviasi Kritis — Status Pintu Tanpa Reed Switch

| Metadata | Value |
|---|---|
| Status | **Q15=C diterima dengan risiko; waiver ditandatangani 20 Des 2026** |
| Sumber | Jawaban owner Q3/Q4/Q15 pada `open-questions.md` |
| Prioritas PRD terkait | §0.2 poin 1, §1.2, §5, §6.1/6.3/6.4, §12, §20, §26 AC-03/AC-05/AC-09 |

---

## 1. Permintaan owner vs PRD

Owner menyatakan:

- reed switch belum dipasang dan untuk sementara tidak dipakai;
- tidak ada sensor/microswitch kunci;
- status pintu terbuka/tertutup ditentukan dari solenoid.

PRD menyatakan sebaliknya:

- reed switch **wajib** untuk MVP (§12.1);
- firmware harus memakai sensor pintu fisik (§1.2, §6.1 langkah 25);
- sistem tidak boleh menyatakan pintu terkunci hanya dari output relay (§5, §12.3);
- sensor rusak/ambiguitas → `UNKNOWN`, jangan klaim closed/completed (§20, AC-09);
- emergency override fisik wajib (§6.4, §12.3, §32).

---

## 2. Mengapa solenoid tidak boleh dipetakan ke `DoorState`

| Fakta yang diketahui solenoid | Fakta yang tidak dibuktikan |
|---|---|
| Relay/actuator sedang diberi perintah unlock/lock | Pintu benar-benar terbuka/tertutup |
| Koil berenergi/tidak berenergi | Bolt masuk/mengunci fisik |
| Command diterapkan | Paket benar-benar masuk dan tertinggal di box |

Karena solenoid ini **power-to-unlock**, kondisi tidak berenergi memang lebih aman (cenderung terkunci), tetapi tetap hanya merupakan **asumsi mekanis**, bukan pembacaan sensor. Memakainya sebagai `DoorState.CLOSED` akan melanggar urutan prioritas PRD dan berisiko notifikasi palsu.

---

## 3. Keputusan planning yang berlaku sekarang

1. `DoorState` tetap memiliki `OPEN`, `CLOSED`, `UNKNOWN`, tetapi tanpa reed firmware **harus** mengirim `UNKNOWN`.
2. Field solenoid `lockActuatorState` tetap dipisah: `UNLOCK_COMMAND_APPLIED`, `LOCK_COMMAND_APPLIED`, `UNKNOWN`, `FAULT`.
3. Q15=C menambah field **`actuatorInferredDoorState`** (`INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN`) sebagai status perkiraan, bukan `DoorState`.
4. `lockVerified = false` selama tidak ada sensor posisi bolt.
5. Completion dari status perkiraan memakai `CompletionSource.SOLENOID_INFERRED` hanya setelah penerimaan risiko tertulis.
6. Notifikasi/UI tidak boleh berkata "pintu tertutup" atau "terkunci fisik"; wajib "diperkirakan tertutup dari status solenoid (tanpa sensor)".

---

## 4. Opsi penyelesaian yang diajukan

### Opsi A — Pasang reed switch (direkomendasikan)

- Tambah reed switch/door contact NC/NO ke enclosure.
- `events/door/state` aktif; debounce 50–100 ms.
- Alur PRD penuh dapat dijalankan.
- AC-03, AC-05, AC-09 dapat ditandai lolos.
- Dampak: biaya komponen kecil + wiring + uji meja.

**Rekomendasi arsitek:** pilih ini sebelum box dipakai nyata.

### Opsi B — Interim aman tanpa reed

- `doorState = UNKNOWN` permanen.
- Tidak ada `delivery/completed` otomatis dari firmware.
- Owner boleh melakukan **manual administrative completion** melalui dashboard:
  - hanya owner login;
  - wajib centang konfirmasi "paket telah saya verifikasi berada di dalam box";
  - simpan `completionSource = MANUAL_ADMIN`, `doorStateAtCompletion = UNKNOWN`, `lockVerified = false`;
  - audit log menyimpan identitas owner + alasan;
  - teks WhatsApp: "Keberadaan paket dikonfirmasi manual oleh pemilik", bukan "pintu tertutup".
- Tombol/tombol selesai di keypad tetap boleh mengirim finish request untuk berat, tetapi tidak boleh memicu completion final.
- AC-05 dan AC-09 **tidak lolos penuh**; perlu waiver risiko tertulis owner.

### Opsi C — Solenoid sebagai indikator pintu — **DIPILIH OWNER**

- Owner menerima risiko false-positive.
- Planning tetap tidak menamainya `DoorState`; disimpan sebagai `actuatorInferredDoorState`.
- Completion dapat memakai `CompletionSource.SOLENOID_INFERRED` setelah penerimaan risiko tertulis.
- `lockVerified = false` dan teks notifikasi/UI memakai label "perkiraan", bukan fakta sensor.
- AC-03/AC-05/AC-09 ditandai **waived dengan risiko**, bukan lolos penuh.
- Template penerimaan risiko: `04-risk-acceptance-door-state.md`.

---

## 5. Gate yang terdampak

| Gate | Status saat ini |
|---|---|
| Phase 2 boot-safe/polarity/power | Bisa dilanjutkan dengan catatan flyback wajib |
| Phase 2 door sensor test | Uji mock `UNKNOWN` + `actuatorInferredDoorState`; reed tidak diuji |
| Phase 3 OTP mock | Bisa dilanjutkan dengan field inferensi & purpose baru |
| Phase 4 transaksi fisik otomatis | **Blocked** sampai `04-risk-acceptance-door-state.md` ditandatangani |
| Phase 5 dashboard | Bisa dilanjutkan dengan label "perkiraan dari solenoid"; manual-complete sebagai fallback |
| Phase 6 WA received notif | Teks wajib "diperkirakan tertutup dari status solenoid (tanpa sensor)" |
| Phase 7 AC-03/AC-05/AC-09 | Waived dengan risiko sampai Opsi A diimplementasikan |

---

## 6. Migrasi ke kondisi penuh

Jika Q15=C dipakai lalu kemudian migrasi ke A:

1. Pasang reed switch dan ubah `DoorState` dari `UNKNOWN` ke hasil sensor.
2. Aktifkan `events/door/state`; `actuatorInferredDoorState` menjadi diagnostik pendukung saja.
3. Ubah completion source dari `SOLENOID_INFERRED` ke `DEVICE_EVENT`.
4. Ulangi 15 skenario E2E + tambahan Q7/Q12/Q15.
5. Tutup waiver di `04-risk-acceptance-door-state.md` dan tandai AC-03/AC-05/AC-09 lolos penuh.

---

## 7. Penandatanganan

Keputusan Q15=C sudah dipilih. Yang masih diperlukan:

- [x] Pilihan Q15 = C (18 Des 2026).
- [ ] Pernyataan penerimaan risiko tertulis di `04-risk-acceptance-door-state.md`.
- [ ] Tanggal efektif.
- [ ] Rencana migrasi ke A bila false-positive terjadi.
