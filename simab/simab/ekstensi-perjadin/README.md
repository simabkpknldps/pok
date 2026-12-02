# SiMAB Cek Kegiatan (Perjadin Nasional)

Ekstensi Chrome/Edge untuk `https://satu.kemenkeu.go.id/perjadin2/*` (tabel Pertanggungjawaban).
Kode ini disalin dari berkas ZIP add-on "perjadin" (diunggah lewat halaman Add-on SiMAB) agar
perubahannya tercatat di repo. Perbarui add-on lewat tombol **Unggah versi baru** di halaman Add-on.

## Berkas
- `content.js` : kolom STATUS SIMAB, cek Nomor ST ke database, auto-update LPT, popup mini kegiatan.
- `background.js` : semua panggilan ke Supabase/Apps Script (login, kegiatan, POK, pegawai, Jarwo, Drive).
- `popup.html/js` : login NIP + password SiMAB.
- `hook.js` (v1.1, `world: MAIN`) : menangkap PDF Surat Tugas yang dikeluarkan e-Perjadin.
- `kirim.js` (v1.1) : tombol Kirim ke SiMAB dan popup konfirmasi.

## Kirim ke SiMAB (v1.1)
Tombol muncul di bawah status tiap baris. Aktif hanya bila status **Belum Ada di SiMAB** dan baris punya
nomor ST berformat `ST-xxxx/...`. Nonaktif untuk **Ada di SiMAB** dan **Belum ada ST** (rekam manual lewat Jarwo).

1. Link Nomor ST diklik otomatis. `hook.js` (aktif hanya selama proses) menangkap PDF dari: `URL.createObjectURL`
   (+ `<a download>` / `window.open`), respons `fetch`/XHR bertipe PDF, JSON berisi base64 PDF, atau tautan
   langsung (diunduh `background.js` dengan cookie sesi). Hanya berkas berawalan `%PDF` yang diterima.
2. Bila tidak tertangkap dalam beberapa detik, popup meminta PDF dipilih dari komputer (alur sama), dan
   menyediakan "Rincian teknis" yang bisa disalin untuk diagnosa.
3. PDF dikirim ke fungsi Supabase `jarwo` (`mode: extract`), sama dengan unggah dokumen di Jarwo.
4. Popup konfirmasi (sama dengan kartu Surat Tugas Jarwo): No. ST, tujuan, tanggal, **MAK** (saran Jarwo atau
   Pilih MAK lain), **pelaksana + jumlah**. Peringatan bila nomor di PDF berbeda dengan nomor di e-Perjadin.
5. Simpan: satu baris `kegiatan` per pelaksana (kolom sama dengan Jarwo). Untuk MAK 524111/524113, PDF diunggah
   ke Google Drive (aksi `uploadStKegiatan`) dan tautannya masuk `kegiatan.st_link`. Nomor ST ganda diperingatkan.

Izin tambahan v1.1: `https://*.kemenkeu.go.id/*` (unduh PDF tautan langsung), `script.google.com` dan
`script.googleusercontent.com` (unggah ke Drive). Setelah memperbarui, muat ulang ekstensi dan tab e-Perjadin.
