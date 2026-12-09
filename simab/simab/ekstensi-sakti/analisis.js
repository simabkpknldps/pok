// Analisis kuitansi oleh Jarwo + pencocokan ke daftar supplier dan COA (FA Detail) yang tersimpan di ekstensi.
(function () {
    const P = self.__skPeta; if (!P) return;
    const normal = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\b(pt|cv|ud|toko|tb|pd|koperasi|kop)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const kata = (t) => normal(t).split(' ').filter(w => w.length > 2);
    function skor(a, b) {        // kemiripan kata (Dice) 0..1
        const A = new Set(kata(a)), B = new Set(kata(b)); if (!A.size || !B.size) return 0;
        let n = 0; A.forEach(w => { if (B.has(w)) n++; }); return (2 * n) / (A.size + B.size);
    }
    const base64 = (buf) => { let s = ''; const u = new Uint8Array(buf), k = 0x8000; for (let i = 0; i < u.length; i += k) s += String.fromCharCode.apply(null, u.subarray(i, i + k)); return btoa(s); };

    async function analisis(file) {
        const mime = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/jpeg');
        if (file.size > 4_400_000) throw new Error('Berkas ' + (file.size / 1048576).toFixed(1) + ' MB terlalu besar untuk dianalisis (maks sekitar 4 MB). Kecilkan dulu atau isi manual.');
        const b64 = base64(await file.arrayBuffer());
        const r = await new Promise((ok) => { try { chrome.runtime.sendMessage({ type: 'jarwo-baca', berkas: b64, mime }, (x) => ok(x || { error: 'Ekstensi tidak menjawab. Muat ulang tab SAKTI.' })); } catch (e) { ok({ error: 'Ekstensi dimuat ulang. Tekan F5 pada tab SAKTI.' }); } });
        if (!r || r.error || !r.hasil) throw new Error((r && r.error) || 'Jarwo tidak memberi hasil.');
        return { hasil: r.hasil, sisa: r.sisa };
    }

    // Supplier tersimpan: baris-baris tabel dengan kolom bernama (NPWP / Nama ...).
    async function cocokSupplier(h) {
        const d = await P.bacaData(); const s = d.supplier; if (!s || !s.baris || !s.baris.length) return { daftar: [], ada: false };
        const kol = (s.kolom || []).map(k => String(k).toLowerCase());
        const geser = Math.max(0, (s.baris[0] || []).length - kol.length);
        const iN = kol.findIndex(k => /npwp/.test(k)), iNama = kol.findIndex(k => /nama/.test(k));
        const ambil = (b, i) => (i < 0 ? '' : String(b[i + geser] || ''));
        const npwp = String(h.npwp || '').replace(/\D/g, '');
        const hasil = s.baris.map(b => {
            const np = ambil(b, iN).replace(/\D/g, ''), nm = ambil(b, iNama) || b.join(' ');
            let sk = skor(h.penyedia, nm); if (npwp && np && (np === npwp || np.endsWith(npwp) || npwp.endsWith(np))) sk = 2;
            return { nama: nm, npwp: ambil(b, iN), skor: sk };
        }).filter(x => x.skor > 0.2).sort((a, b) => b.skor - a.skor).slice(0, 5);
        return { daftar: hasil, ada: true };
    }
    // COA: item FA Detail untuk tahun dokumen, diurutkan menurut kemiripan uraian/rincian dengan nama item + nama akun.
    async function cocokCoa(h, tahunPilih) {
        const d = await P.bacaData(); const tahun = tahunPilih || Number((h.tanggal || '').slice(0, 4)) || Number(Object.keys(d.fa || {}).sort().pop()) || new Date().getFullYear();
        const fa = (d.fa || {})[tahun]; if (!fa) return { tahun, ada: false, daftar: [] };
        const teks = [h.uraian].concat((h.rincian || []).map(x => x.nama)).join(' ');
        const daftar = fa.item.map(it => ({ it, skor: Math.max(skor(teks, it.uraian + ' ' + it.akunNama), skor(h.uraian, it.uraian)) + (h.total && it.sisa >= h.total ? 0.05 : 0) }))
            .filter(x => x.skor > 0.05).sort((a, b) => b.skor - a.skor).slice(0, 6);
        return { tahun, ada: true, daftar };
    }
    // Pencarian bebas di seluruh item FA Detail: semua kata yang diketik harus ada (kode akun, kegiatan, uraian, dst).
    async function cariCoa(kueri, tahunPilih) {
        const d = await P.bacaData(); const tahun = tahunPilih || Number(Object.keys(d.fa || {}).sort().pop()) || new Date().getFullYear();
        const fa = (d.fa || {})[tahun]; if (!fa) return { tahun, ada: false, daftar: [] };
        const kata2 = String(kueri || '').toLowerCase().split(/\s+/).filter(Boolean);
        if (!kata2.length) return { tahun, ada: true, daftar: [] };
        const daftar = fa.item.filter(it => { const t = [it.kegiatan, it.kro, it.akun, it.akunNama, it.item, it.uraian].join(' ').toLowerCase(); return kata2.every(w => t.includes(w)); }).slice(0, 30).map(it => ({ it, skor: 1 }));
        return { tahun, ada: true, daftar };
    }
    self.__skAnalisis = { analisis, cocokSupplier, cocokCoa, cariCoa, skor };
})();
