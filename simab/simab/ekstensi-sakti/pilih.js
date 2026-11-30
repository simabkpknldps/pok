// Memilih baris detail COA di popup "Cari Detail COA" (fungsi murni, bisa diuji di Node).
(function () {
    const STOP = new Set(['belanja', 'barang', 'keperluan', 'untuk', 'kantor', 'pembayaran', 'operasional', 'layanan', 'dengan', 'yang', 'dari', 'pada', 'dalam', 'rapat', 'kegiatan', 'jasa', 'biaya', 'pengadaan', 'pembelian', 'beli', 'bayar', 'perkantoran']);
    const angka = s => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
    const kata = s => String(s || '').toLowerCase().replace(/^\s*\d+\s*-\s*/, '').split(/[^a-z0-9]+/).filter(w => w.length > 3 && !STOP.has(w));
    const mirip = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))));

    // Nama item dinormalkan: awalan kode "000118 - " / "000001. ", teks "(pagu dana ...)", huruf kecil, hanya a-z0-9.
    // HARUS sama dengan nmItem di js/sakti-kirim.js (sisi SiMAB).
    const nm = s => String(s || '').toLowerCase().replace(/^\s*\d+\s*[-.]\s*/, '').replace(/\(\s*pagu dana[^)]*\)/g, '').replace(/[^a-z0-9]+/g, '');
    const kodeItem = s => (String(s || '').match(/^\s*(\d+)/) || [0, '0'])[1];

    // Batasi baris ke RO / komponen / sub komponen milik MAK (popup menampilkan semua detail pada akun itu).
    // Kode RO saja tidak unik antar-KRO, jadi nama RO dan nama sub komponen (bila diberikan) dipakai sebagai saringan lanjutan.
    const ketat = s => nm(String(s || '').replace(/\[[^\]]*\]/g, ''));
    function saringLokasi(rows, lok) {
        if (!lok) return rows;
        const ok = (t, kode, mulaiNol) => !kode || new RegExp('^\\s*' + (mulaiNol ? '0?' : '') + String(kode).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\b|\\s|$)', 'i').test(String(t || ''));
        let s = rows.filter(o => ok(o.c[0], lok.ro, false) && ok(o.c[1], lok.komp, false) && ok(o.c[2], lok.sub, true));
        if (!s.length) s = rows;
        const nama = (arr, idx, teks) => {
            const k = ketat(teks); if (!k || arr.length < 2) return arr;
            const h = arr.filter(o => { const t = ketat(o.c[idx]); return t && (t.includes(k) || k.includes(t)); });
            return h.length ? h : arr;
        };
        s = nama(s, 0, lok.roNama);
        s = nama(s, 2, lok.subNama);
        return s;
    }

    // Cocokkan nama detail POK (dari DJA) dengan item di popup. Nama kembar dibedakan dengan urutan kode item (job.ordinal dari job.kembar).
    function cocokNama(rows, job) {
        const kp = nm(job.petunjukItem); if (!kp) return null;
        let calon = rows.filter(o => nm(o.c[3]) === kp);
        let cara = 'nama persis';
        if (!calon.length) {
            const longgar = rows.filter(o => { const t = nm(o.c[3]); return t.length >= 8 && kp.length >= 8 && (t.includes(kp) || kp.includes(t)); });
            if (longgar.length === 1) return { baris: longgar[0], alasan: 'nama detail POK "' + job.petunjukItem + '" cocok dengan item "' + longgar[0].c[3] + '" (mirip)' };
            return null;
        }
        if (calon.length === 1) {
            if ((Number(job.kembar) || 1) > 1) return { ragu: true, alasan: 'POK punya ' + job.kembar + ' detail bernama sama, tetapi SAKTI hanya menampilkan 1 ("' + calon[0].c[3] + '"). Pilih sendiri.' };
            return { baris: calon[0], alasan: cara + ' "' + calon[0].c[3] + '"' };
        }
        const kembar = Number(job.kembar) || 0, ord = Number(job.ordinal);
        if (kembar === calon.length && ord >= 0 && ord < calon.length) {
            const urut = calon.slice().sort((a, b) => Number(kodeItem(a.c[3])) - Number(kodeItem(b.c[3])));
            return { baris: urut[ord], alasan: 'nama kembar: item ke-' + (ord + 1) + ' dari ' + kembar + ' → "' + urut[ord].c[3] + '"' };
        }
        return { ragu: true, alasan: calon.length + ' item di SAKTI bernama sama ("' + calon[0].c[3] + '") sedangkan POK mencatat ' + (kembar || 1) + '. Pilih sendiri.' };
    }

    // rows: [{c:[RO,Komponen,SubKomponen,Item,Pagu,Sisa], hal}] ; job: {uraian,jumlah,itemUraian,itemPagu,selaluCek,petunjukItem,ordinal,kembar,lok:{ro,komp,sub}}
    function pilihBaris(rowsSemua, job) {
        const jml = Number(job.jumlah) || 0;
        const rows = (job.itemUraian || job.itemPagu) ? rowsSemua : saringLokasi(rowsSemua, job.lok);
        if (job.itemUraian || job.itemPagu) {                                  // petunjuk eksplisit (mode uji)
            const k = String(job.itemUraian || '').toLowerCase().split(/\s+/).filter(w => w.length > 3);
            const calon = rows.filter(o => { const t = o.c.join(' ').toLowerCase(); return (!k.length || k.every(w => t.includes(w))) && (!job.itemPagu || o.c.some(x => angka(x) === Number(job.itemPagu))); });
            return calon.length === 1 ? { baris: calon[0], alasan: 'cocok dengan petunjuk itemUraian/itemPagu' } : { ragu: true, alasan: calon.length ? calon.length + ' baris cocok dengan petunjuk.' : 'tidak ada baris yang cocok dengan petunjuk.' };
        }
        const nama = cocokNama(rows, job);
        if (nama && nama.ragu) return nama;
        if (nama && nama.baris) {
            const sisa = nama.baris.c[5];
            if (sisa && angka(sisa) < jml) return { ragu: true, alasan: 'detail "' + nama.baris.c[3] + '" sisa pagunya ' + angka(sisa) + ', kurang dari ' + jml + '.' };
            return nama;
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
    self.__skPilih = { pilihBaris, kata, angka, nm, saringLokasi };
})();
