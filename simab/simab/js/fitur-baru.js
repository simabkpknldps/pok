/**
 * Info fitur baru:
 *  1) Popup di awal (sekali per sesi login) berisi daftar fitur baru, dengan kotak
 *     "Jangan tampilkan lagi" (disimpan per pegawai & per versi popup).
 *  2) Setiap update fitur masuk ke lonceng notifikasi; saat diklik detailnya tampil
 *     dan notifikasinya hilang (status dibaca disimpan di browser per pegawai).
 *
 * CARA MENAMBAH UPDATE BARU: tambahkan satu objek di paling atas FITUR_UPDATE.
 * Mau popup muncul lagi untuk semua orang: naikkan FITUR_POPUP.versi.
 */
const FITUR_POPUP = {
    versi: '2026-11-27',
    judul: 'Fitur baru di SiMAB',
    item: [
        ['fa-solid fa-file-signature', 'Konsep LPT otomatis', 'Jarwo menyusun konsep Laporan Perjalanan Dinas dari PDF Surat Tugas, bisa diunduh Word dan PDF, lengkap dengan kop kantor, TTE, dan halaman foto dokumentasi.'],
        ['fa-solid fa-building', 'Pejabat & kop surat per kantor', 'Pengaturan Pejabat dan kop LPT kini terpisah untuk tiap kantor.'],
        ['fa-solid fa-ellipsis-vertical', 'Daftar Kegiatan lebih ringkas', 'Kolom Status dan Aksi tetap terlihat saat tabel digeser, dan aksi dibuka lewat tombol titik tiga.'],
        ['fa-solid fa-user-clock', 'Monitoring User', 'Admin dapat melihat siapa yang sedang login dan login terakhir tiap pegawai.']
    ]
};

// Terbaru paling atas. untuk: 'semua' | 'admin' (admin kantor & superadmin)
const FITUR_UPDATE = [
    { id: 'u-2026-12-15-laporan-keuangan', tanggal: '2026-12-15', untuk: 'admin', judul: 'Menu baru: Laporan Keuangan', isi: 'Unggah Excel hasil unduhan MyIntress, SiMAB menyusun dokumen Word LK dan CaLK (sampul, ringkasan, LRA, Neraca, LO, LPE, CaLK A sampai F, lampiran). Angka dan narasi baku terisi otomatis; penjelasan sebab naik/turun diisi di halaman.' },
    { id: 'u-2026-12-04-register-ulang', tanggal: '2026-12-04', untuk: 'semua', judul: 'Add-on: No. Register tidak muncul pada detil berikutnya', isi: 'Perbaikan: saat merekam lebih dari satu detil, bila KPPN dan No. Register tidak muncul karena Sumber Dana sudah terisi, add-on memilih ulang Sumber Dana lalu melanjutkan. Butuh add-on SAKTI versi 0.10.7.' },
    { id: 'u-2026-12-04-balasan-bot', tanggal: '2026-12-04', untuk: 'admin', judul: 'Pantau balasan ke nomor bot', isi: 'Di halaman Pengingat LPT ada tombol Cek balasan (superadmin): menampilkan pesan WhatsApp yang dikirim pegawai ke nomor bot. Perlu pembaruan bot (catatBalasanSimab) dan menjalankan ulang supabase-pengingat-lpt.sql.' },
    { id: 'u-2026-12-04-pengingat-popup', tanggal: '2026-12-04', untuk: 'admin', judul: 'Pengingat WhatsApp per nomor ST', isi: 'Di Daftar Kegiatan (menu aksi baris perjalanan dinas) dan di halaman Pengingat LPT kini ada popup WhatsApp: pilih nomor ST, pilih siapa saja penerimanya, pilih jenis pesan dan sunting isinya sebelum dikirim. Jalankan ulang supabase-pengingat-lpt.sql.' },
    { id: 'u-2026-12-04-pengingat-lpt', tanggal: '2026-12-04', untuk: 'admin', judul: 'Pengingat LPT lewat WhatsApp', isi: 'Menu baru Pengingat LPT (admin dan superadmin): daftar pelaksana perjalanan dinas yang selesai lebih dari 3 hari tetapi LPT belum tercatat, kirim pengingat ke WhatsApp sekali klik atau otomatis tiap hari kerja pukul 08.00 WITA. Nomor WA dipakai dari verifikasi di Pengaturan > Keamanan akun, atau diisi admin. Jalankan supabase-pengingat-lpt.sql sekali.' },
    { id: 'u-2026-12-03-sd-pnp', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: Sumber Dana PNBP dikenali (PNP)', isi: 'Di SAKTI Sumber Dana PNBP berlabel "PNP"; add-on kini memilihnya. Butuh add-on SAKTI versi 0.10.6.' },
    { id: 'u-2026-12-03-jumlah-potongan-4', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: Jumlah potongan pajak (perbaikan keempat)', isi: 'Percobaan lain untuk digit terakhir Jumlah potongan yang tertinggal. Butuh add-on SAKTI versi 0.10.5.' },
    { id: 'u-2026-12-03-jumlah-potongan-3', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: Jumlah potongan pajak (perbaikan ketiga)', isi: 'Kolom Jumlah di dialog Akun Potongan SAKTI membaca nilai satu tombol terlambat. Add-on kini menekan satu tombol tambahan setelah digit terakhir. Butuh add-on SAKTI versi 0.10.4.' },
    { id: 'u-2026-12-03-jumlah-potongan-2', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: angka terakhir potongan tidak hilang', isi: 'Perbaikan: Jumlah potongan pajak sempat tersimpan kehilangan digit terakhir (4550 jadi 455). Kini diisi seperti ketikan asli. Butuh add-on SAKTI versi 0.10.3.' },
    { id: 'u-2026-12-03-jumlah-potongan', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: Jumlah potongan pajak terisi benar', isi: 'Perbaikan: isian Jumlah di dialog Akun Potongan kini diketik per digit agar SAKTI menerimanya (sebelumnya muncul "Jumlah harus diisi"). Butuh add-on SAKTI versi 0.10.2.' },
    { id: 'u-2026-12-03-uraian-terkunci', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on: tahan terhadap SAKTI yang kembali ke daftar', isi: 'Bila setelah memilih Wajib Pajak SAKTI kembali sendiri ke daftar Perintah Bayar (Uraian terkunci), add-on menunggu lalu mengulang dari tombol Rekam satu kali. Butuh add-on SAKTI versi 0.10.1.' },
    { id: 'u-2026-12-03-pajak-jarwo', tanggal: '2026-12-03', untuk: 'semua', judul: 'Potongan pajak di kartu Jarwo', isi: 'Kartu kuitansi Jarwo kini punya bagian "Potongan pajak (opsional)". Pajak yang dipilih ikut direkam ke SAKTI (Detail Akun Potongan) saat Simpan. Butuh add-on SAKTI 0.10.0.' },
    { id: 'u-2026-12-03-potongan-pajak', tanggal: '2026-12-03', untuk: 'semua', judul: 'Potongan pajak di Kirim ke SAKTI', isi: 'Di popup Kirim ke SAKTI ada bagian "Potongan pajak (opsional)": tambah PPN (411211/910), PPh 22 (411122/910), PPh 23 (411124/104), PPh 21 (411121/402) atau Deposit (411618/100); jumlah PPN, PPh 22 dan PPh 23 dihitung otomatis dan bisa diubah. Add-on mengisinya di Detail Akun Potongan, untuk SPBy biasa maupun akun BAST. Butuh add-on SAKTI versi 0.10.0.' },
    { id: 'u-2026-12-03-wp-kembar', tanggal: '2026-12-03', untuk: 'semua', judul: 'Pencarian Wajib Pajak lebih tepat', isi: 'Bila satu supplier punya beberapa baris di SAKTI (No WP/WB beda tahun, NPWP sama), add-on memakai baris paling atas dan tidak lagi menawarkan mendaftarkan ulang. Butuh add-on SAKTI versi 0.9.9.' },
    { id: 'u-2026-12-03-bast-521811', tanggal: '2026-12-03', untuk: 'semua', judul: 'Akun 521811 (dengan BAST) otomatis ke SAKTI', isi: 'Untuk akun 521811, Kirim ke SAKTI kini mengikuti alur SAKTI yang memakai BAST: mencentang "Ada BAST", memilih baris di Lampiran BAST yang cocok (akun dan jumlah), mengisi uraian, lalu menyimpan. Bila baris BAST tidak ketemu atau kembar, add-on berhenti dan Anda memilih sendiri lalu klik Lanjutkan. Butuh add-on SAKTI versi 0.9.8.' },
    { id: 'u-2026-12-05-tte-dnp', tanggal: '2026-12-02', untuk: 'semua', judul: 'TTE otomatis DNP perjalanan dinas', isi: 'Di popup Kirim ke SAKTI (akun 524), DNP yang belum ber-TTE kini bisa diproses otomatis lewat Satu Kemenkeu: nomor ST distempel di kanan atas, diunggah ke TTE Eksternal, di-TTE dengan PIN, PPK ditambahkan sebagai penandatangan, lalu hasilnya diunduh dan dilanjutkan ke SAKTI. Jalan manual tetap ada. Butuh add-on SAKTI versi 0.9.0.' },
    { id: 'u-2026-12-03-jenis-bayar', tanggal: '2026-12-03', untuk: 'semua', judul: 'Penanda UP / TUP pada kegiatan', isi: 'Kegiatan kini punya kolom Jenis Bayar (UP, TUP, LS, atau KKP). Terisi otomatis saat dikirim ke SAKTI, bisa diubah lewat menu Aksi > Jenis bayar, dan bisa difilter di Daftar Kegiatan. Di popup SP2D, pilih jenisnya agar satu SPM berisi satu jenis; baris lama yang belum bertanda ikut ditandai. Admin perlu menjalankan supabase-jenis-bayar.sql sekali.' },
    { id: 'u-2026-12-04-eperjadin-kirim', tanggal: '2026-12-03', untuk: 'semua', judul: 'Add-on e-Perjadin: tombol Kirim ke SiMAB', isi: 'Di halaman Pertanggungjawaban e-Perjadin, tiap ST yang berstatus Belum Ada di SiMAB kini punya tombol Kirim ke SiMAB. Klik, PDF ST diambil otomatis, dibaca Jarwo, lalu Anda konfirmasi MAK dan jumlah sebelum disimpan (PDF ikut ke Drive). Perbarui add-on lewat menu Add-on (versi 1.1.0).' },
    { id: 'u-2026-12-03-tanggal-penting', tanggal: '2026-12-03', untuk: 'semua', judul: 'Tanggal Penting di Dashboard', isi: 'Dashboard menampilkan garis waktu 30 hari ke depan berisi tanggal penting dari Info Perbendaharaan (batas ajuan UP/TUP, SPM-LS, SPM kontraktual, dan lainnya), lengkap dengan hitung mundur ke tanggal terdekat. Klik untuk membuka Info Perbendaharaan. Bisa disembunyikan lewat pengaturan kartu dashboard.' },
    { id: 'u-2026-12-03-perjadin-sakti', tanggal: '2026-12-03', untuk: 'semua', judul: 'Perjalanan dinas (akun 524) bisa dikirim ke SAKTI', isi: 'Di daftar kegiatan, menu Kirim ke SAKTI untuk akun 524 membuka popup unggah DNP. SiMAB membaca nomor dokumen DNPD dan nilai tiap pejabat, mencocokkannya dengan data kegiatan, menyesuaikan selisih nama/jumlah/tanggal, mengunggah DNP ke semua baris, lalu ekstensi merekam lewat Interkoneksi Non Bast > E-Perjadin. Setelah tersimpan, status menjadi Terbayar dan bertanda SAKTI. Perbarui ekstensi SAKTI ke 0.8.3 di menu Add-on.' },
    { id: 'u-2026-12-02-tema-xp-linux', tanggal: '2026-12-02', untuk: 'semua', judul: 'Tema Windows XP dan Linux', isi: 'Dua tema baru: Windows XP (Luna) dan Linux gaya Ubuntu. Pilih lewat ikon palet di header.' },
    { id: 'u-2026-12-02-tema-win95', tanggal: '2026-12-02', untuk: 'semua', judul: 'Tema Windows 95', isi: 'Tersedia tema Windows 95. Pilih lewat ikon palet di header.' },
    { id: 'u-2026-12-02-tema-pixel', tanggal: '2026-12-02', untuk: 'semua', judul: 'Tema Pixel dan tema di halaman login', isi: 'Tersedia tema Pixel (retro 8-bit). Halaman login dan Dashboard Pimpinan kini ikut tema yang dipilih lewat ikon palet di header.' },
    { id: 'u-2026-12-01-tema', tanggal: '2026-12-01', untuk: 'semua', judul: 'Tema tampilan baru', isi: 'Tampilan SiMAB kini bergaya kaca. Pilih tema (Teal Kaca, Senja, Samudra, atau iOS Terang klasik) lewat ikon palet di header atau menu Tema Tampilan di sidebar. Pilihan tersimpan di peramban Anda.' },
    { id: 'u-2026-12-01-rekanan-baru', tanggal: '2026-12-01', untuk: 'semua', judul: 'Rekanan baru otomatis didaftarkan di SAKTI', isi: 'Bila nama penyedia belum ada di SAKTI, SiMAB menampilkan formulir (NPWP, rekening, alamat, provinsi, kabupaten). Setelah dikonfirmasi, ekstensi membuka Bendahara > Referensi > Referensi Wajib Pajak / Wajib Setor, merekam rekanan, lalu mengulang pencatatan perintah bayar. Perbarui ekstensi SAKTI ke 0.7.6 di menu Add-on.' },
    { id: 'u-2026-11-30-multi-detail', tanggal: '2026-11-30', untuk: 'semua', judul: 'Satu SPBy, beberapa detail', isi: 'Di Jarwo, kartu kuitansi punya tombol + Tambah detail dalam SPBy ini (satu akun yang sama, mis. honorarium). Tiap detail tetap satu baris kegiatan, sedangkan SAKTI mencatatnya sebagai satu perintah bayar. Pencocokan detail COA di SAKTI kini memakai nama detail POK (termasuk nama kembar). Perlu menjalankan supabase-sakti-paket.sql dan memperbarui ekstensi SAKTI di menu Add-on.' },
    { id: 'u-2026-11-30-addon', tanggal: '2026-11-30', untuk: 'semua', judul: 'Halaman Add-on', isi: 'Menu baru Add-on berisi ekstensi browser pendukung SiMAB (SAKTI dan Cek Kegiatan Perjadin Nasional). Pasang dengan satu langkah dari SiMAB; bila ada versi baru, muncul di lonceng dan cukup tekan Perbarui.' },
    { id: 'u-2026-11-30-sakti-kirim', tanggal: '2026-11-30', untuk: 'semua', judul: 'Catat ke SAKTI langsung dari SiMAB', isi: 'Saat sesi SAKTI aktif, kuitansi yang disimpan lewat Jarwo dapat otomatis dicatat di SAKTI (Mencatat Perintah Bayar) dan nomor SPBy terisi sendiri di uraian. Ada tombol "Kirim ke SAKTI" di menu aksi Kegiatan untuk data yang belum tercatat, dan pengaturan Catat otomatis di Pengaturan › SAKTI. Perjalanan dinas belum termasuk.' },
    { id: 'u-2026-11-30-kuitansi', tanggal: '2026-11-30', untuk: 'semua', judul: 'Kuitansi foto/PDF tersimpan di Drive', isi: 'Foto atau PDF kuitansi yang diunggah (lewat Jarwo atau Dokumen PDF) kini otomatis tersimpan di Google Drive dan tertaut ke kegiatan. Nomor SPBy dapat diisi saat merekam, dan kegiatan yang sudah tercatat di SAKTI diberi tanda.' },
    { id: 'u-2026-11-27-monitoring', tanggal: '2026-11-27', untuk: 'admin', judul: 'Monitoring User', isi: 'Menu baru Monitoring User di sidebar menampilkan siapa yang sedang login, halaman yang dibuka, dan login terakhir tiap pegawai.' }
];

(function () {
    const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { } return null; };
    const nip = () => ls('nip') || '';
    const adm = () => ls('admin') === '1' || ls('superadmin') === '1';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const kunciBaca = () => 'fiturBacaId_' + nip();

    function sudahBaca() { try { return new Set(JSON.parse(ls(kunciBaca()) || '[]')); } catch (e) { return new Set(); } }
    function tandaiBaca(id) { const s = sudahBaca(); s.add(id); ls(kunciBaca(), JSON.stringify([...s])); }

    window.fiturBaruBelumDibaca = function () {
        const s = sudahBaca();
        const addon = (window.__addonNotif || []).filter(u => !s.has(u.id));      // pembaruan add-on (js/pages/addon.js)
        return addon.concat(FITUR_UPDATE.filter(u => (u.untuk !== 'admin' || adm()) && !s.has(u.id)));
    };

    function tutup() { const m = document.getElementById('fb-modal'); if (m) m.remove(); }
    function modal(html) {
        tutup();
        const w = document.createElement('div');
        w.id = 'fb-modal';
        w.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:16px';
        w.innerHTML = `<div style="background:#fff;border-radius:20px;max-width:480px;width:100%;max-height:88vh;overflow:auto;padding:24px;box-shadow:0 20px 60px -10px rgba(0,0,0,.35)">${html}</div>`;
        w.addEventListener('click', e => { if (e.target === w) tutup(); });
        document.body.appendChild(w);
        return w;
    }

    // Detail satu update (dari lonceng): tandai dibaca -> hilang dari daftar
    window.bukaFiturUpdate = function (id) {
        const u = FITUR_UPDATE.find(x => x.id === id) || (window.__addonNotif || []).find(x => x.id === id);
        if (!u) return;
        tandaiBaca(id);
        if (typeof refreshNotifikasi === 'function') refreshNotifikasi();
        if (u.aksi === 'addon') { if (typeof navigate === 'function') navigate('addon'); return; }
        const w = modal(`<div style="font-size:12px;color:#6e6e73">${esc(u.tanggal)} · Pembaruan fitur</div>
            <h3 style="font-size:18px;font-weight:700;margin:4px 0 10px">${esc(u.judul)}</h3>
            <p style="font-size:14px;line-height:1.55;color:#1d1d1f">${esc(u.isi)}</p>
            <div style="text-align:right;margin-top:18px"><button id="fb-ok" style="background:#0071e3;color:#fff;border:0;border-radius:10px;padding:8px 18px;font-weight:600;cursor:pointer">Tutup</button></div>`);
        w.querySelector('#fb-ok').onclick = tutup;
    };

    function tampilPopup() {
        if (!nip()) return;
        const kunci = 'fiturBaruSembunyi_' + nip();
        if (ls(kunci) === FITUR_POPUP.versi) return;
        try { if (sessionStorage.getItem('fiturBaruTampil') === FITUR_POPUP.versi) return; } catch (e) { }
        const daftar = FITUR_POPUP.item.map(([ik, jd, tx]) => `
            <div style="display:flex;gap:12px;margin-top:14px">
                <div style="width:38px;height:38px;border-radius:11px;background:#e8f1fd;color:#0071e3;display:flex;align-items:center;justify-content:center;flex:none"><i class="${ik}"></i></div>
                <div><div style="font-weight:600;font-size:14px">${esc(jd)}</div><div style="font-size:12.5px;color:#6e6e73;line-height:1.5">${esc(tx)}</div></div>
            </div>`).join('');
        const w = modal(`<h3 style="font-size:19px;font-weight:700"><i class="fa-solid fa-wand-magic-sparkles" style="color:#0071e3"></i> ${esc(FITUR_POPUP.judul)}</h3>
            ${daftar}
            <label style="display:flex;align-items:center;gap:8px;margin-top:20px;font-size:13px;cursor:pointer"><input type="checkbox" id="fb-skip"> Jangan tampilkan lagi</label>
            <div style="text-align:right;margin-top:14px"><button id="fb-ok" style="background:#0071e3;color:#fff;border:0;border-radius:10px;padding:9px 22px;font-weight:600;cursor:pointer">Mengerti</button></div>`);
        const simpan = () => {
            try { sessionStorage.setItem('fiturBaruTampil', FITUR_POPUP.versi); } catch (e) { }
            const c = document.getElementById('fb-skip');
            if (c && c.checked) ls(kunci, FITUR_POPUP.versi);
        };
        w.querySelector('#fb-ok').onclick = () => { simpan(); tutup(); };
        w.addEventListener('click', e => { if (e.target === w) simpan(); });
        try { sessionStorage.setItem('fiturBaruTampil', FITUR_POPUP.versi); } catch (e) { }
    }

    window.tampilPopupFiturBaru = tampilPopup;
    const mulai = () => setTimeout(tampilPopup, 1200);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();
