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

## Rekanan baru (v0.7)
Bila pencarian Wajib Pajak pada form Perintah Bayar tidak menemukan nama penyedia, runner melapor `butuh-wp`. SiMAB meminta data (NPWP, rekening, alamat, provinsi, kabupaten) lalu mengirim ulang job dengan `buatWP`. Runner membuka Bendahara > Referensi > Referensi Wajib Pajak / Wajib Bayar, menekan Rekam, memilih Rekanan / Supplier, mengisi isian, Simpan, kembali ke Mencatat Perintah Bayar, dan merekam ulang dari awal (nama dicari lagi). Bila Wajib Pajak masih tidak ditemukan sesudah didaftarkan, proses berhenti (tidak berulang).

## Perjalanan dinas, akun 524 (v0.8)
Job dengan `perjadin: {noDok, total}` memakai alur lain (`jalankanPerjadin`): Rekam, dropdown Interkoneksi Non Bast = E Perjadin, popup "Uang Muka E-Perjadin" dibaca (semua halaman paginator) dan baris ber-No Dok yang sama dengan DNP dipilih lewat tombol Pilih (nilai dibandingkan dengan total DNP; bila beda/tidak ada, berhenti ragu dan bisa dilanjutkan). Isian form sesudah Pilih dicatat di log, Tanggal/Jenis diisi hanya bila kosong, Uraian diisi dari SiMAB (opsi 1), lalu Simpan form utama. SiMAB (js/sakti-perjadin.js) membaca DNP PDF, mencocokkan nama, menyesuaikan nilai, dan mengunggah DNP sebelum mengirim job.

## Buka halaman Perintah Bayar otomatis (v0.8.4)
Bila tab SAKTI sedang di halaman lain, runner membuka Mencatat Perintah Bayar sendiri sebelum merekam: menutup dialog yang tertinggal, membuka sidebar yang menciut, mengklik Pembayaran > RUH Pembayaran > Mencatat Perintah Bayar, dan bila menu tidak terlihat memakai kotak Pencarian Menu. Bila tetap gagal, log menampilkan menu yang terlihat untuk diagnosa.

## TTE otomatis DNP (v0.9.0)
Untuk perjalanan dinas (akun 524), DNP yang diunggah ke popup "Kirim ke SAKTI" di SiMAB dicek: bila belum memiliki tanda tangan digital (DS) sungguhan (tulisan "Ditandatangani secara elektronik" ada di semua DNP, jadi tidak dipakai; yang dicek struktur tanda tangan PDF), muncul pilihan **TTE otomatis** (atau "Lanjut tanpa TTE" untuk jalan manual lama).

Alur TTE otomatis, dikerjakan ekstensi di tab Satu Kemenkeu (`tte.js`, `tte-hook.js`):
1. SiMAB menstempel nomor ST (mis. `ST-2162/KNL.1401/2026`) di kanan atas halaman 1 DNP.
2. Nadine > TTE Eksternal > Tambah File, nama dan deskripsi `DNP <nomor ST>`, Simpan.
3. Ikon mata > TTE File > PIN (satu kali; PIN salah tidak diulang otomatis).
4. Tab Arsip > ikon mata > Tambah Penandatangan > Pegawai Internal > nama PPK > centang > Simpan.
5. Download; PDF hasilnya dikembalikan ke SiMAB dan dilanjutkan seperti DNP unggahan manual.

Catatan:
- PIN diketik di popup SiMAB tiap kali, hanya dikirim ke ekstensi, tidak disimpan dan tidak masuk log.
- Nama PPK diambil dari Pengaturan > Pejabat dan bisa diubah di popup.
- Bila proses terhenti, "Coba lagi" melanjutkan dari tahap terakhir (dokumen yang sudah ada di File TTE / Arsip tidak diunggah ulang). Log bisa disalin; tombol biru "SiMAB: salin struktur TTE" di halaman Satu Kemenkeu menyalin ringkasan layar untuk diagnosis.
- Elemen halaman dicari lewat teks tombol, bukan kelas CSS; bila Satu Kemenkeu mengubah tampilan, kirim log untuk disesuaikan.

## Akun dengan BAST, mis. 521811 (v0.9.8)
Alur SAKTI berbeda: Tanggal, Jenis, NPWP, lalu centang "Ada BAST". Sumber Dana, KPPN, Cara Penarikan, No. Register, Program, Aktifitas, KRO, Lokasi dan Detail Akun Belanja terisi otomatis dari BAST yang dipilih di tabel "Lampiran BAST". Add-on memilih satu baris yang akunnya dan jumlahnya cocok dengan SiMAB; bila nol atau lebih dari satu baris cocok, berhenti (RAGU) agar baris dipilih manual, lalu Lanjutkan. Jumlah Total Belanja SAKTI harus sama dengan SiMAB sebelum Uraian diisi dan Simpan ditekan. Daftar akun BAST: `AKUN_BAST` di `js/sakti-kirim.js`.

## Potongan pajak (v0.10.0)
`job.potongan = [{akun, setoran, jumlah}]` diisi di Detail Akun Potongan: Tambah > Akun > Jenis Setoran > Jumlah > Simpan untuk tiap pajak, lalu Jumlah Total Potongan diperiksa sama dengan jumlah di SiMAB sebelum Simpan form utama. Berlaku untuk SPBy biasa dan mode BAST. SPP LS belum.
