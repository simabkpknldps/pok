# Ekstensi SiMAB - Deteksi Sesi SAKTI

Memberi tahu SiMAB apakah tab SAKTI (sakti.kemenkeu.go.id) sedang terbuka dan sudah login.
Tidak membaca atau menyimpan kata sandi, hanya mengirim status aktif/tidak aktif.

Pasang di Chrome/Edge:
1. Buka `chrome://extensions` (Edge: `edge://extensions`), aktifkan **Mode pengembang**.
2. Klik **Muat yang belum dikemas** (Load unpacked), pilih folder `ekstensi-sakti` ini.
3. Buka SiMAB dan SAKTI di tab terpisah. Di SiMAB, penanda "SAKTI" di samping nama berubah hijau (Aktif) dalam ±10 detik.

Bila alamat SiMAB bukan `*.github.io`, ubah `matches` kedua di `manifest.json`.

## Satu SPBy, beberapa detail (v0.6)
Job dari SiMAB boleh berisi `details` (daftar detail pada satu akun). Runner mengisi detail pertama seperti biasa, lalu untuk tiap detail berikutnya menekan Tambah di dialog Pendetailan, memilih baris di popup Cari Detail COA, mengisi Nilai, dan Simpan detail; terakhir Keluar, Simpan akun, Simpan form utama. Pemilihan baris (`pilih.js`) mencocokkan nama detail POK (dinormalkan) dengan kolom Item popup; nama kembar dibedakan dengan urutan kode item. Bila ragu, proses berhenti dan bisa dilanjutkan (resume) dari detail yang tertunda.
