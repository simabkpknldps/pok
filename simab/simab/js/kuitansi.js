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

    window.kuitansiSiapkan = kuitansiSiapkan;
    window.kuitansiUnggah = kuitansiUnggah;
})();
