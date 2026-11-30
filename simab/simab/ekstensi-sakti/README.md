# Ekstensi SiMAB - Deteksi Sesi SAKTI

Memberi tahu SiMAB apakah tab SAKTI (sakti.kemenkeu.go.id) sedang terbuka dan sudah login.
Tidak membaca atau menyimpan kata sandi, hanya mengirim status aktif/tidak aktif.

Pasang di Chrome/Edge:
1. Buka `chrome://extensions` (Edge: `edge://extensions`), aktifkan **Mode pengembang**.
2. Klik **Muat yang belum dikemas** (Load unpacked), pilih folder `ekstensi-sakti` ini.
3. Buka SiMAB dan SAKTI di tab terpisah. Di SiMAB, penanda "SAKTI" di samping nama berubah hijau (Aktif) dalam ±10 detik.

Bila alamat SiMAB bukan `*.github.io`, ubah `matches` kedua di `manifest.json`.
