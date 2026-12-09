// Gabung beberapa berkas (PDF / foto) menjadi satu PDF di komputer pengguna, lalu pasang ke kolom unggah SAKTI.
(function () {
    const SK = self.__sk; if (!SK) return;
    const { terlihat, bersih } = SK;
    const A4 = [595.28, 841.89], BATAS_MB = 10;

    function jpegDariGambar(file) {        // webp/gif/bmp/png besar -> JPEG lewat kanvas
        return new Promise((ok, gagal) => {
            const url = URL.createObjectURL(file), img = new Image();
            img.onload = () => {
                const maks = 2400, sk = Math.min(1, maks / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sk); c.height = Math.round(img.naturalHeight * sk);
                const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
                c.toBlob(async (b) => { URL.revokeObjectURL(url); b ? ok(new Uint8Array(await b.arrayBuffer())) : gagal(new Error('Gagal mengubah gambar ' + file.name)); }, 'image/jpeg', 0.88);
            };
            img.onerror = () => { URL.revokeObjectURL(url); gagal(new Error('Gambar tidak bisa dibaca: ' + file.name)); };
            img.src = url;
        });
    }
    async function gabung(files, namaKeluar) {
        const PL = self.PDFLib; if (!PL) throw new Error('Pustaka PDF tidak termuat. Perbarui ekstensi lalu F5 tab SAKTI.');
        if (!files.length) throw new Error('Belum ada berkas dipilih.');
        const out = await PL.PDFDocument.create();
        for (const f of files) {
            const jenis = (f.type || '').toLowerCase(), nama = (f.name || '').toLowerCase();
            if (jenis === 'application/pdf' || nama.endsWith('.pdf')) {
                const src = await PL.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
                (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
            } else if (/^image\//.test(jenis) || /\.(jpe?g|png|webp|gif|bmp)$/.test(nama)) {
                const byte = (jenis === 'image/jpeg' || /\.jpe?g$/.test(nama)) ? new Uint8Array(await f.arrayBuffer()) : await jpegDariGambar(f);
                const img = await out.embedJpg(byte);
                const land = img.width > img.height, [lb, tg] = land ? [A4[1], A4[0]] : A4, m = 24;
                const sk = Math.min((lb - 2 * m) / img.width, (tg - 2 * m) / img.height, 1);
                const w = img.width * sk, h = img.height * sk;
                const page = out.addPage([lb, tg]); page.drawImage(img, { x: (lb - w) / 2, y: (tg - h) / 2, width: w, height: h });
            } else throw new Error('Jenis berkas tidak didukung: ' + f.name + ' (pakai PDF, JPG, PNG, atau WEBP).');
        }
        const byte = await out.save();
        const mb = byte.length / 1048576;
        const nama = (bersih(namaKeluar, 80) || 'Kuitansi').replace(/\.pdf$/i, '') + '.pdf';
        return { file: new File([byte], nama, { type: 'application/pdf' }), halaman: out.getPageCount(), mb, besar: mb > BATAS_MB };
    }

    // Kolom unggah di SAKTI (PrimeNG p-fileupload memakai input file tersembunyi). Pilih yang paling mungkin: dalam dialog teratas, lalu yang terlihat.
    function cariInputBerkas() {
        const semua = [...document.querySelectorAll('input[type=file]')].filter(i => !i.closest('#sk-mn'));   // kolom pilih berkas milik pop-up SiMAB tidak dihitung
        const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat); const atas = dlg[dlg.length - 1];
        let kand = atas ? semua.filter(i => atas.contains(i)) : [];
        if (!kand.length) kand = semua.filter(i => terlihat(i.parentElement || i));
        if (!kand.length) kand = semua;
        return { kand, total: semua.length };
    }
    const tungguMs = (ms) => new Promise(r => setTimeout(r, ms));
    async function pasangKeSakti(file) {
        let { kand } = cariInputBerkas();
        if (!kand.length) {        // form belum dalam mode Rekam: tombol unggah di bagian bawah form baru muncul setelah Rekam
            const rekam = [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && !b.closest('#sk-mn') && /^\s*Rekam\s*$/i.test(b.textContent) && !b.disabled);
            if (rekam) { rekam.click(); for (let i = 0; i < 10 && !kand.length; i++) { await tungguMs(400); kand = cariInputBerkas().kand; } }
        }
        if (!kand.length) {        // kolom unggah baru dibuat setelah tombol/tab unggah ditekan
            const pola = [/^Upload Dokumen Pendukung$/i, /^Upload$/i, /^Upload Dokumen/i];
            for (const re of pola) {
                const e = [...document.querySelectorAll('button, a, li, span, label')].filter(x => terlihat(x) && !x.closest('#sk-mn') && !x.closest('.ui-dialog') && !x.querySelector('button, a') && re.test(bersih(x.textContent, 60)))[0];
                if (!e) continue;
                (e.closest('button, a, li, [role=tab]') || e).click();
                for (let i = 0; i < 8 && !kand.length; i++) { await tungguMs(400); kand = cariInputBerkas().kand; }
                if (kand.length) break;
            }
        }
        return pasangKe(file, cariInputBerkas());
    }
    function pasangKe(file, c) {
        const { kand, total } = c;
        if (!kand.length) {
            const petunjuk = [...document.querySelectorAll('button, a, span, li, label')].filter(e => terlihat(e) && !e.closest('#sk-mn') && !e.querySelector('button, a') && /unggah|upload|lampiran|dokumen|berkas|file/i.test(bersih(e.textContent, 40)))
                .map(e => bersih(e.textContent, 30)).filter((t, i, a) => t && a.indexOf(t) === i).slice(0, 8);
            throw new Error('Kolom unggah dokumen SAKTI tidak ditemukan. Pastikan form dalam mode Rekam, lalu ulangi.' + (petunjuk.length ? ' Terkait dokumen di halaman ini: ' + petunjuk.join(' | ') + '.' : ' Tidak ada tombol/tab terkait dokumen di halaman ini.'));
        }
        if (kand.length > 1) throw new Error(kand.length + ' kolom unggah ditemukan (dari ' + total + '); tidak bisa dipastikan mana yang benar. Buka dialog unggah yang dimaksud saja, lalu ulangi.');
        const inp = kand[0], dt = new DataTransfer(); dt.items.add(file);
        inp.files = dt.files;
        inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
        return 'berkas dipasang ke kolom unggah (' + (inp.accept || 'semua jenis') + ')';
    }
    // Setelah berkas dipasang, SAKTI memunculkan popup baru: tunggu lalu catat strukturnya (untuk pengisian otomatis tahap berikut).
    async function tungguPopupBaru(sebelum, ms) {
        const t0 = Date.now();
        while (Date.now() - t0 < (ms || 15000)) {
            const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat).filter(d => !sebelum.includes(d));
            if (dlg.length) { await tungguMs(1200); return dlg[dlg.length - 1]; }
            await tungguMs(400);
        }
        return null;
    }
    self.__skKuitansi = { gabung, pasangKeSakti, cariInputBerkas, tungguPopupBaru };
})();
