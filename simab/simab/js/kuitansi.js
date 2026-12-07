/**
 * Kuitansi: foto atau PDF -> PDF -> Google Drive -> tautan masuk kegiatan.dokumen_link.
 *  - kuitansiSiapkan(file): foto (jpg/png/webp) diubah jadi PDF A4; PDF dipakai apa adanya.
 *  - kuitansiUnggah(file, {id, uraian, nomor_spm}): unggah ke Drive (lewat Apps Script yang sama
 *    dengan popup Dokumen PDF) lalu simpan tautannya ke tabel kegiatan. Mengembalikan tautan.
 */
(function () {
    const MAKS_MB = 10;
    const adalahPdf = f => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
    const adalahFoto = f => f && (/^image\//.test(f.type || '') || /\.(jpe?g|png|webp|heic)$/i.test(f.name || ''));

    function bacaFoto(file) {
        return new Promise((ok, gagal) => {
            const url = URL.createObjectURL(file), img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); ok(img); };
            img.onerror = () => { URL.revokeObjectURL(url); gagal(new Error('Foto tidak bisa dibaca (format tidak didukung browser).')); };
            img.src = url;
        });
    }

    async function fotoKePdf(file) {
        const img = await bacaFoto(file);
        const sisiMaks = 1800, skala = Math.min(1, sisiMaks / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * skala), h = Math.round(img.naturalHeight * skala);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
        const jpg = cv.toDataURL('image/jpeg', 0.82);
        const lib = await window.muatJsPdf();
        const A4 = [595.28, 841.89], miring = w > h;
        const doc = new lib.jsPDF({ unit: 'pt', format: 'a4', orientation: miring ? 'landscape' : 'portrait' });
        const pw = miring ? A4[1] : A4[0], ph = miring ? A4[0] : A4[1], m = 24;
        const r = Math.min((pw - 2 * m) / w, (ph - 2 * m) / h);
        doc.addImage(jpg, 'JPEG', (pw - w * r) / 2, m, w * r, h * r, undefined, 'FAST');
        const nama = (file.name || 'kuitansi').replace(/\.[^.]+$/, '') + '.pdf';
        return new File([doc.output('blob')], nama, { type: 'application/pdf' });
    }

    async function kuitansiSiapkan(file) {
        if (!file) throw new Error('File kosong.');
        let f = file;
        if (!adalahPdf(file)) {
            if (!adalahFoto(file)) throw new Error('File harus berupa foto (JPG/PNG) atau PDF.');
            if (!window.muatJsPdf) throw new Error('Pustaka pembuat PDF belum siap, muat ulang halaman.');
            f = await fotoKePdf(file);
        }
        if (f.size > MAKS_MB * 1024 * 1024) throw new Error('Ukuran file maksimal ' + MAKS_MB + ' MB.');
        return f;
    }

    function keBase64(file) {
        return new Promise((ok, gagal) => {
            const r = new FileReader();
            r.onload = () => ok(String(r.result).split(',')[1]);
            r.onerror = () => gagal(new Error('Gagal membaca file.'));
            r.readAsDataURL(file);
        });
    }

    async function kuitansiUnggah(file, meta) {
        const pdf = await kuitansiSiapkan(file);
        const res = await apiPost({
            action: 'uploadDokumenKegiatan', id: meta.id, fileData: await keBase64(pdf), fileName: pdf.name,
            uraian: meta.uraian || '', nomorSPM: meta.nomor_spm || ''
        }, 90000);
        if (!res || res.status !== 'success' || !res.link) throw new Error((res && res.message) || 'Unggah ke Drive gagal.');
        await waitSupabaseAuthReady();
        const { error } = await sb.from('kegiatan').update({ dokumen_link: res.link }).eq('id', meta.id);
        if (error) throw new Error(error.message);
        (window.kgAllRows || []).forEach(r => { if (String(r.A) === String(meta.id)) r.T = res.link; });
        return res.link;
    }

    // ---- Banyak file (foto dan/atau PDF) -> satu PDF, berurutan sesuai pilihan ----
    let pdfLibMuat = null;
    function muatPdfLib() {
        if (window.PDFLib) return Promise.resolve(window.PDFLib);
        if (!pdfLibMuat) pdfLibMuat = new Promise((ok, gagal) => {
            const sc = document.createElement('script');
            sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
            sc.onload = () => window.PDFLib ? ok(window.PDFLib) : gagal(new Error('Pustaka penggabung PDF gagal dimuat.'));
            sc.onerror = () => { pdfLibMuat = null; gagal(new Error('Pustaka penggabung PDF tidak bisa diunduh. Periksa koneksi internet.')); };
            document.head.appendChild(sc);
        });
        return pdfLibMuat;
    }

    async function kuitansiGabung(files) {
        files = Array.from(files || []).filter(Boolean);
        if (!files.length) throw new Error('Tidak ada file.');
        if (files.length === 1) return kuitansiSiapkan(files[0]);
        const sebagian = [];
        for (const f of files) {
            if (adalahPdf(f)) sebagian.push(f);
            else if (adalahFoto(f)) { if (!window.muatJsPdf) throw new Error('Pustaka pembuat PDF belum siap, muat ulang halaman.'); sebagian.push(await fotoKePdf(f)); }
            else throw new Error('"' + (f.name || 'file') + '" bukan foto (JPG/PNG) atau PDF.');
        }
        const { PDFDocument } = await muatPdfLib();
        const hasil = await PDFDocument.create();
        for (const f of sebagian) {
            let src;
            try { src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true }); }
            catch (e) { throw new Error('PDF "' + (f.name || '') + '" tidak bisa dibaca/digabung (mungkin rusak atau terkunci).'); }
            (await hasil.copyPages(src, src.getPageIndices())).forEach(pg => hasil.addPage(pg));
        }
        const bytes = await hasil.save();
        const nama = (files[0].name || 'dokumen').replace(/\.[^.]+$/, '') + '-gabungan.pdf';
        const out = new File([bytes], nama, { type: 'application/pdf' });
        if (out.size > MAKS_MB * 1024 * 1024) throw new Error('Hasil gabungan ' + (out.size / 1048576).toFixed(1) + ' MB, melebihi batas ' + MAKS_MB + ' MB. Kurangi jumlah/ukuran file.');
        return out;
    }

    window.kuitansiGabung = kuitansiGabung;
    window.kuitansiSiapkan = kuitansiSiapkan;
    window.kuitansiUnggah = kuitansiUnggah;
})();
