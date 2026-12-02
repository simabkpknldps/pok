/**
 * TTE otomatis DNP perjalanan dinas lewat Satu Kemenkeu (Nadine > TTE Eksternal).
 *  - stempelNomorSt(): menambah teks nomor ST di kanan atas halaman 1 DNP (pdf-lib).
 *  - punyaDS(): deteksi tanda tangan digital (DS) di PDF; tulisan "Ditandatangani secara elektronik" ada di semua DNP jadi tidak dipakai.
 *  - jalankan(): kirim perintah ke ekstensi SAKTI (tab Satu Kemenkeu) dan menunggu PDF hasil TTE.
 * PIN TTE hanya dipegang di memori halaman dan dikirim ke ekstensi; tidak disimpan di mana pun.
 */
(function () {
    const PDFLIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
    let janji = null;
    function muatPdfLib() {
        if (window.PDFLib) return Promise.resolve(window.PDFLib);
        if (janji) return janji;
        janji = new Promise((ok, gagal) => {
            const s = document.createElement('script'); s.src = PDFLIB_URL;
            s.onload = () => window.PDFLib ? ok(window.PDFLib) : gagal(new Error('pdf-lib tidak tersedia'));
            s.onerror = () => { janji = null; gagal(new Error('Gagal memuat pustaka pdf-lib (periksa koneksi internet).')); };
            document.head.appendChild(s);
        });
        return janji;
    }
    // Nomor ST "ST-2162/KNL.1401/2026" di kanan atas halaman pertama, biru (seperti stempel manual selama ini).
    async function stempelNomorSt(buf, noSt) {
        const L = await muatPdfLib();
        const doc = await L.PDFDocument.load(buf, { ignoreEncryption: true });
        const font = await doc.embedFont(L.StandardFonts.Helvetica);
        const hal = doc.getPage(0), { width, height } = hal.getSize();
        const ukuran = 10, lebar = font.widthOfTextAtSize(noSt, ukuran);
        hal.drawText(noSt, { x: width - lebar - Math.max(36, width * 0.06), y: height - Math.max(30, height * 0.05), size: ukuran, font, color: L.rgb(0.07, 0.45, 0.78) });
        return await doc.save();
    }
    // Tulisan "Ditandatangani secara elektronik" sudah ada di semua DNP (hanya penanda tempat), jadi yang dicek adalah
    // tanda tangan digital (DS) sungguhan: kamus tanda tangan PDF memuat /ByteRange dan /Contents (tidak pernah dalam object stream).
    function punyaDS(buf) {
        const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
        let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        return /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/.test(t) && /\/Contents\s*</.test(t);
    }
    const sudahTte = punyaDS;
    const ambilNoSt = (t) => { const m = String(t || '').match(/ST\s*-\s*\d+\s*\/\s*[A-Za-z0-9.]+\s*\/\s*\d{4}/i); return m ? m[0].replace(/\s+/g, '') : ''; };

    const keB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    const dariB64 = (b) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

    // opsi: {pdf:Uint8Array, noSt, ppk, pin}; naikProgres(teks). Hasil: {pdf:Uint8Array, log}. Galat membawa .log
    function kerjakan(job, naikProgres) {
        return new Promise((selesai, tolak) => {
            const reqId = 'tte' + Date.now() + Math.random().toString(36).slice(2, 6);
            let acked = false, beres = false;
            const akhir = (fn, v) => { if (beres) return; beres = true; window.removeEventListener('message', dengar); clearTimeout(t1); clearTimeout(t2); fn(v); };
            const dengar = (e) => {
                if (e.source !== window || !e.data || e.data.reqId !== reqId) return;
                const m = e.data;
                if (m.simab === 'sakti-ack' && m.cmd === 'tte-dnp') {
                    acked = true; if (!m.ok) akhir(tolak, Object.assign(new Error(m.pesan || 'Ekstensi menolak perintah.'), { log: '' }));
                } else if (m.simab === 'tte-hasil') {
                    if (m.status === 'jalan') { if (naikProgres) naikProgres(m.pesan || ''); }
                    else if (m.status === 'sukses') akhir(selesai, { pdf: dariB64(m.pdf), log: m.log || '' });
                    else akhir(tolak, Object.assign(new Error(m.pesan || 'Proses TTE gagal.'), { log: m.log || '', langkah: m.langkah || '' }));
                }
            };
            window.addEventListener('message', dengar);
            const t1 = setTimeout(() => { if (!acked) akhir(tolak, Object.assign(new Error('Ekstensi SAKTI tidak merespons. Pastikan ekstensi versi 0.9.1 atau lebih baru terpasang dan dimuat ulang di halaman ekstensi, lalu tekan Ctrl+F5 di halaman SiMAB.'), { log: '' })); }, 15000);
            const t2 = setTimeout(() => akhir(tolak, Object.assign(new Error('Proses TTE melewati batas waktu 8 menit. Periksa tab Satu Kemenkeu.'), { log: '' })), 8 * 60 * 1000);
            window.postMessage({ simabCmd: 'tte-dnp', reqId, job }, location.origin);
        });
    }
    function jalankan(opsi, naikProgres) {
        return kerjakan({ nama: 'DNP ' + opsi.noSt, deskripsi: 'DNP ' + opsi.noSt, ppk: opsi.ppk, ppkNip: opsi.ppkNip || '', pin: opsi.pin, pdfBase64: keB64(opsi.pdf) }, naikProgres);
    }
    // Hanya mengambil dokumen yang sudah di-TTE (manual di Nadine) dari TTE Eksternal > Arsip.
    function ambil(opsi, naikProgres) { return kerjakan({ mode: 'ambil', nama: 'DNP ' + opsi.noSt }, naikProgres); }
    window.saktiTte = { stempelNomorSt, sudahTte, punyaDS, ambilNoSt, jalankan, ambil };
})();
