// Memilih baris detail COA di popup "Cari Detail COA" (fungsi murni, bisa diuji di Node).
(function () {
    const STOP = new Set(['belanja', 'barang', 'keperluan', 'untuk', 'kantor', 'pembayaran', 'operasional', 'layanan', 'dengan', 'yang', 'dari', 'pada', 'dalam', 'rapat', 'kegiatan', 'jasa', 'biaya', 'pengadaan', 'pembelian', 'beli', 'bayar', 'perkantoran']);
    const angka = s => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
    const kata = s => String(s || '').toLowerCase().replace(/^\s*\d+\s*-\s*/, '').split(/[^a-z0-9]+/).filter(w => w.length > 3 && !STOP.has(w));
    const mirip = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))));

    // rows: [{c:[RO,Komponen,SubKomponen,Item,Pagu,Sisa], hal}] ; job: {uraian,jumlah,itemUraian,itemPagu,selaluCek}
    function pilihBaris(rows, job) {
        const jml = Number(job.jumlah) || 0;
        if (job.itemUraian || job.itemPagu) {                                  // petunjuk eksplisit (mode uji)
            const k = String(job.itemUraian || '').toLowerCase().split(/\s+/).filter(w => w.length > 3);
            const calon = rows.filter(o => { const t = o.c.join(' ').toLowerCase(); return (!k.length || k.every(w => t.includes(w))) && (!job.itemPagu || o.c.some(x => angka(x) === Number(job.itemPagu))); });
            return calon.length === 1 ? { baris: calon[0], alasan: 'cocok dengan petunjuk itemUraian/itemPagu' } : { ragu: true, alasan: calon.length ? calon.length + ' baris cocok dengan petunjuk.' : 'tidak ada baris yang cocok dengan petunjuk.' };
        }
        if (job.selaluCek) return { ragu: true, alasan: 'akun ini (mis. honorarium) selalu perlu dicek detilnya.' };
        const cukup = rows.filter(o => !o.c[5] || angka(o.c[5]) >= jml);
        if (!cukup.length) return { ragu: true, alasan: 'tidak ada detail dengan sisa pagu mencukupi (' + jml + ').' };
        if (job.petunjukItem) {                                                    // nama detail dari POK SiMAB
            const kp = kata(job.petunjukItem);
            if (kp.length) {
                const sp = cukup.map(o => ({ o, s: kata(o.c[3]).filter(t => kp.some(x => mirip(x, t))).length })), mp = Math.max(...sp.map(x => x.s));
                const atas = sp.filter(x => x.s === mp);
                if (mp >= 1 && atas.length === 1) return { baris: atas[0].o, alasan: 'nama detail POK "' + job.petunjukItem + '" cocok dengan item "' + atas[0].o.c[3] + '"' };
            }
        }
        const u = kata(job.uraian);
        const skor = cukup.map(o => ({ o, s: kata(o.c[3]).filter(t => u.some(x => mirip(x, t))).length }));
        const maks = Math.max(...skor.map(x => x.s));
        if (maks >= 1) {
            const atas = skor.filter(x => x.s === maks);
            if (atas.length === 1) return { baris: atas[0].o, alasan: 'kata kunci uraian cocok dengan item "' + atas[0].o.c[3] + '"' };
            return { ragu: true, alasan: atas.length + ' item sama-sama cocok dengan uraian.' };
        }
        if (rows.length === 1) return { baris: rows[0], alasan: 'satu-satunya detail pada akun ini' };
        return { ragu: true, alasan: 'uraian tidak cocok dengan item mana pun (' + cukup.length + ' dari ' + rows.length + ' detail punya sisa pagu cukup).' };
    }
    self.__skPilih = { pilihBaris, kata, angka };
})();
