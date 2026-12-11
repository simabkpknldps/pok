/**
 * Perjalanan dinas (akun 524) -> SAKTI.
 * Alur: tombol "Kirim ke SAKTI" pada kegiatan akun 524 -> popup unggah DNP (Daftar Nominatif Perjalanan Dinas, PDF)
 *  1. DNP dibaca: No Dok (DNPD-xxxxx/538065/2026), tanggal, tiap pejabat (nama, NIP, tgl, jumlah biaya), total.
 *  2. Dicocokkan dengan baris kegiatan di SiMAB (nama); selisih nama/jumlah/tanggal bisa disesuaikan ke isi DNP.
 *  3. DNP diunggah ke Drive dan tautannya dipasang di semua baris yang ikut.
 *  4. Ekstensi merekam di SAKTI: Interkoneksi Non Bast = E-Perjadin, memilih dokumen sesuai No Dok, uraian, simpan.
 *  5. Semua baris: tgl_bayar terisi, status Terbayar, uraian diawali (SPBy-n), tag SAKTI.
 */
(function () {
    const K = () => window.__saktiKit;
    const rp = (n) => 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
    const angka = (t) => parseInt(String(t || '').replace(/\D/g, ''), 10) || 0;
    const tokens = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    const BULAN = { januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6, juli: 7, agustus: 8, september: 9, oktober: 10, november: 11, desember: 12 };
    const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    // 11/16/2026 (bulan/hari/tahun, format cetakan e-Perjadin); bila angka pertama > 12 dianggap hari/bulan.
    function tglSlash(t) {
        const m = String(t || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (!m) return '';
        let a = +m[1], b = +m[2]; if (a > 12) { const x = a; a = b; b = x; }
        return iso(m[3], a, b);
    }

    // Teks DNP -> {noDok, tanggal, total, orang:[{nama,nip,golongan,mulai,selesai,hari,jumlah,bank,rekening}]}
    function parseDnp(teks) {
        const t = String(teks || '').replace(/\s+/g, ' ').trim();
        const r = { noDok: '', tanggal: '', total: 0, orang: [], kodeBeban: '' };
        const nd = t.match(/DNPD\s*-?\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d{4})/i); if (nd) r.noDok = 'DNPD-' + nd[1] + '/' + nd[2] + '/' + nd[3];
        const tg = t.match(/Tanggal\s+(\d{1,2})(?:\s*-\s*\d{1,2})?\s+([A-Za-z]+)\s+(\d{4})/); if (tg && BULAN[tg[2].toLowerCase()]) r.tanggal = iso(tg[3], BULAN[tg[2].toLowerCase()], +tg[1]);
        const kb = t.match(/Kode Pembebanan\s*:\s*(\S+)/i); if (kb) r.kodeBeban = kb[1];
        const awal = t.search(/\b1\s+[^,]{3,60},\s*NIP\s*:/); if (awal < 0) return r;
        const badan = t.slice(awal);
        const kepala = [...badan.matchAll(/(?:^|\s)(\d{1,3})\s+([A-Za-z.'\- ]{3,70}?),\s*NIP\s*:\s*(\d{15,20})\s*,\s*((?:Eselon\s+)?[IVX]+\s*\/\s*[A-Za-z0-9./]*)/gi)];     // NIP PNS 18 digit; PPNPN 16 digit dengan 'Eselon IV/Gol.III/II/I'
        kepala.forEach((h, i) => {
            const dari = h.index + h[0].length, sampai = i + 1 < kepala.length ? kepala[i + 1].index : (badan.slice(dari).search(/\sJumlah\s+Rp\s*[\d.]+/) >= 0 ? dari + badan.slice(dari).search(/\sJumlah\s+Rp\s*[\d.]+/) : badan.length);
            const seg = badan.slice(dari, sampai);
            const tgl = seg.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/);
            const hr = seg.match(/(\d+)\s*hari/i);
            const rpAll = [...seg.matchAll(/Rp\s*([\d.]+)/g)].map(x => angka(x[1]));
            const bank = seg.match(/Rp\s*[\d.]+\s+((?:BANK|BPD|PT|BRI|BNI|BTN|BCA|BSI|BTPN|CIMB|DANAMON|PERMATA|PANIN)[A-Z .&]*?)\s+(\d{6,})/);
            r.orang.push({ nama: h[2].trim(), nip: h[3], golongan: h[4].replace(/\s+/g, ''), mulai: tgl ? tglSlash(tgl[1]) : '', selesai: tgl ? tglSlash(tgl[2]) : '', hari: hr ? +hr[1] : 0, jumlah: rpAll.length ? rpAll[rpAll.length - 1] : 0, bank: bank ? bank[1].trim() : '', rekening: bank ? bank[2] : '' });
        });
        const tot = [...t.matchAll(/\sJumlah\s+Rp\s*([\d.]+)/g)]; if (tot.length) r.total = angka(tot[tot.length - 1][1]);
        if (!r.total) r.total = r.orang.reduce((a, o) => a + o.jumlah, 0);
        return r;
    }

    // Skor kemiripan dua nama (irisan kata / kata terpanjang). >= 0.5 dianggap cocok.
    function skorNama(a, b) {
        const A = tokens(a), B = tokens(b); if (!A.length || !B.length) return 0;
        const sama = (x, y) => x === y || (Math.min(x.length, y.length) <= 2 ? x[0] === y[0] && Math.min(x.length, y.length) === 1 : (x.length >= 3 && y.startsWith(x)) || (y.length >= 3 && x.startsWith(y)));
        const dipakai = new Set(); let irisan = 0;
        A.forEach(x => { const j = B.findIndex((y, k) => !dipakai.has(k) && sama(x, y)); if (j >= 0) { dipakai.add(j); irisan++; } });
        const sub = irisan === Math.min(A.length, B.length) && irisan >= 2;
        return Math.max(irisan / Math.max(A.length, B.length), sub ? 0.8 : 0);
    }
    // orang DNP -> baris SiMAB (satu baris hanya untuk satu orang). baris: [{id,pelaksana,mulai,...}]
    function cocokkan(orang, baris) {
        const pakai = new Set(), hasil = orang.map(() => null);
        const pasangan = [];
        orang.forEach((o, i) => baris.forEach((b, j) => { const s = skorNama(o.nama, b.pelaksana) + (o.mulai && o.mulai === b.mulai ? 0.05 : 0); if (s >= 0.5) pasangan.push({ i, j, s }); }));
        pasangan.sort((x, y) => y.s - x.s).forEach(p => { if (hasil[p.i] === null && !pakai.has(p.j)) { hasil[p.i] = p.j; pakai.add(p.j); } });
        // Sisa: bila jumlah orang & baris yang belum terpasang sama dan satu surat tugas (uraian sama), pasangkan berurutan.
        const sisaO = hasil.map((v, i) => v === null ? i : -1).filter(i => i >= 0);
        const sisaB = baris.map((b, j) => (!pakai.has(j) && b.sama) ? j : -1).filter(j => j >= 0);
        if (sisaO.length && sisaO.length === sisaB.length) sisaO.forEach((i, n) => { hasil[i] = sisaB[n]; });
        return hasil;
    }

    async function teksPdf(file) {
        if (typeof window.simabLoadPdfJs !== 'function') throw new Error('Pustaka PDF belum dimuat. Muat ulang halaman.');
        const pdfjs = await window.simabLoadPdfJs();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        let teks = '';
        for (let i = 1; i <= Math.min(doc.numPages, 6); i++) { const pg = await doc.getPage(i); const tc = await pg.getTextContent(); teks += tc.items.map(x => x.str).join(' ') + '\n'; }
        return teks;
    }

    const semuaRows = () => (window.kgRowsSemua ? window.kgRowsSemua() : (window.kgAllRows || []));

    // Baris kandidat: kegiatan akun yang sama (524xxx) yang belum tercatat di SAKTI, yang diklik di urutan pertama.
    function kandidat(row) {
        const akun = K().akunDari(row.B);
        const semua = semuaRows().filter(x => String(x.A) === String(row.A) || (K().akunDari(x.B) === akun && x.SAKTI !== 'sudah' && !/^\s*\(SPBy-\d+\)/i.test(x.C || '')));
        const uniq = []; const lihat = new Set();
        [row, ...semua].forEach(x => { if (!lihat.has(String(x.A))) { lihat.add(String(x.A)); uniq.push(x); } });
        const sama = (x) => String(x.C || '') === String(row.C || '');
        uniq.sort((a, b) => (sama(b) ? 1 : 0) - (sama(a) ? 1 : 0));
        return uniq.map(x => ({ id: x.A, mak: x.B, uraian: x.C, pelaksana: x.D, tujuan: x.E, tglSt: x.F, mulai: x.G, selesai: x.H, jumlah: Number(x.M) || 0, dok: x.T, sama: sama(x) }));
    }

    // Opsi 1 "Salin Uraian": surat tugas, tanggal ST, tujuan, nama pertama; " dkk" hanya bila lebih dari satu baris ikut.
    function buatUraian(ikut, row) {
        const f = ikut.length ? ikut[0] : row, c = ikut.length ? ikut[0].c : null;
        const noST = String((c ? c.uraian : row.C) || '').split(')').pop().trim();
        const tgl = String((c ? c.tglSt : row.F) || row.F || '').slice(0, 10), tuj = (c ? c.tujuan : row.E) || row.E || '';
        const nama = String(ikut.length ? (ikut[0].nama || '') : row.D || '').toUpperCase();
        return 'Belanja barang untuk keperluan perjalanan dinas sesuai surat tugas nomor ' + noST + ' tanggal ' + tgl + ' tujuan ' + tuj + ' an ' + nama + (ikut.length > 1 ? ' dkk' : '');
    }
    // Uraian SPP untuk pembayaran LS (format Catat/Ubah SPP). {SPP} dan {TGL} diisi ekstensi: nomor SPP berikutnya dan tanggal hari ini.
    const tglDMY = (t) => { const m = String(t || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : String(t || ''); };
    function buatUraianLS(ikut, row) {
        const c = ikut.length ? ikut[0].c : null;
        const mentah = String((c ? c.uraian : row.C) || '');
        const noST = (mentah.match(/ST-\d+\/[A-Za-z0-9.]+\/\d{4}/i) || [mentah.split(')').pop().trim()])[0];      // hanya nomor ST, tanpa label seperti "LS" di belakangnya
        const tgl = String((c ? c.tglSt : row.F) || row.F || '').slice(0, 10);
        return 'Pembayaran Belanja Barang Berupa Perjalanan Dinas Sesuai Surat Tugas Nomor ' + noST + ' tanggal ' + tglDMY(tgl) + ' sesuai SPP No. {SPP} tanggal {TGL}';
    }
    window.saktiKirimPerjadin = function (row) {
        const kit = K(); if (!kit) { alert('Modul SAKTI belum termuat. Muat ulang halaman.'); return; }
        const { kotak, tbl, esc, kirimKegiatan, pref } = kit;
        const k = kotak();
        const wadah = document.querySelector('#sk-kirim > div'); if (wadah) wadah.style.maxWidth = '860px';
        const cands = kandidat(row);
        let dnp = null, file = null, peta = [];
        const awal = () => {
            const x = k.isi(`<div style="font-weight:600;margin-bottom:6px">Kirim perjalanan dinas ke SAKTI</div>
                <div style="color:#475569;font-size:13px">${esc(row.C)}<br>${esc(row.D)} · ${rp(row.M)}</div>
                <div style="margin-top:10px;font-size:13px;color:#334155">Unggah <b>DNP</b> (Daftar Nominatif Perjalanan Dinas, PDF) dari e-Perjadin. Nomor dokumen DNP menjadi penyambung dengan SAKTI, dan nilai di SiMAB disesuaikan dengan isinya.</div>
                <input id="pj-file" type="file" accept="application/pdf,.pdf" style="margin-top:10px;font-size:13px">
                <div id="pj-ket" style="margin-top:8px;font-size:12px;color:#64748b"></div>
                <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:13px;color:#334155">Sudah di-TTE di Nadine? <b>Ambil otomatis</b> dari Satu Kemenkeu &gt; TTE Eksternal &gt; Arsip (dokumen bernama "DNP &lt;nomor ST&gt;").</div>
                <div style="display:flex;gap:6px;margin-top:6px;align-items:center"><input id="pj-stambil" type="text" value="${esc((window.saktiTte && window.saktiTte.ambilNoSt(row.C)) || '')}" placeholder="ST-2162/KNL.1401/2026" style="flex:1;min-width:0;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">${tbl('ambil', 'Ambil dari Satu Kemenkeu')}</div>
                ${tbl('batal', 'Batal')}`);
            x.querySelector('[data-a=ambil]').onclick = () => ambilDariNadine(x.querySelector('#pj-stambil').value.replace(/\s+/g, ''));
            x.querySelector('[data-a=batal]').onclick = () => k.tutup();
            x.querySelector('#pj-file').onchange = async (e) => {
                const f = e.target.files[0]; if (!f) return;
                const ket = x.querySelector('#pj-ket'); ket.textContent = 'Membaca DNP...';
                try {
                    const teks = await teksPdf(f), d = parseDnp(teks);
                    if (!d.noDok) throw new Error('Nomor dokumen DNPD tidak ditemukan di PDF. Pastikan file adalah DNP dari e-Perjadin.');
                    if (!d.orang.length) throw new Error('Daftar pejabat perjalanan dinas tidak terbaca di PDF.');
                    if (window.saktiTte && !window.saktiTte.punyaDS(await f.arrayBuffer())) { layarTte(f, d, '', teks); return; }      // belum punya tanda tangan digital (DS): tawarkan TTE otomatis
                    setelahFile(f, d);
                } catch (err) { ket.style.color = '#b91c1c'; ket.textContent = 'Gagal: ' + (err.message || err); }
            };
        };
        // TTE sudah dikerjakan manual di Nadine: ekstensi membuka TTE Eksternal > Arsip dan mengunduh dokumennya; lalu dicocokkan dengan data SiMAB.
        const ambilDariNadine = async (noSt) => {
            const T = window.saktiTte;
            if (!T) { alert('Modul TTE belum termuat. Muat ulang halaman.'); return; }
            if (!/^ST-\d+\/\S+\/\d{4}$/i.test(noSt)) { alert('Nomor ST belum benar. Contoh: ST-2162/KNL.1401/2026'); return; }
            const baris = [];
            const tampil = (j, e) => k.isi(`<div style="font-weight:600;margin-bottom:6px">${j}</div><div style="font-size:12.5px;color:#475569;line-height:1.5">${baris.map(esc).join('<br>')}</div>${e || ''}`);
            const naik = (t) => { baris.push(t); tampil('Mengambil dokumen ber-TTE...', '<div style="margin-top:8px;font-size:11.5px;color:#64748b">Tab Satu Kemenkeu dibuka otomatis. Jangan memakai tab itu sampai selesai.</div>'); };
            try {
                naik('Menghubungi ekstensi...');
                const hasil = await T.ambil({ noSt }, naik);
                naik('Membaca dokumen...');
                const fb = new File([hasil.pdf], 'DNP ' + noSt.replace(/[\/\\]/g, '_') + ' TTE.pdf', { type: 'application/pdf' });
                const tb = await teksPdf(fb), db = parseDnp(tb);
                if (!db.noDok || !db.orang.length) throw new Error('PDF yang diunduh tidak terbaca sebagai DNP (nomor dokumen / daftar pejabat tidak ditemukan). Unduh manual dari Nadine lalu unggah di sini.');
                if (!T.punyaDS(hasil.pdf) && !confirm('Dokumen di Arsip belum memuat tanda tangan digital (DS). Tetap pakai?')) { awal(); return; }
                setelahFile(fb, db);
            } catch (err) {
                const log = err && err.log ? err.log : '';
                const y = k.isi(`<div style="font-weight:600;color:#b91c1c;margin-bottom:6px">Gagal mengambil dokumen dari Satu Kemenkeu</div><div style="font-size:13px;color:#334155">${esc(err.message || err)}</div>
                    ${log ? `<pre style="margin-top:8px;max-height:170px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;font-size:11px;white-space:pre-wrap">${esc(log)}</pre>` : ''}
                    <div style="font-size:11.5px;color:#64748b;margin-top:6px">Alternatif: unduh dokumen ber-TTE dari Nadine sendiri lalu unggah di popup ini.</div>${tbl('lagi', 'Coba lagi')}${tbl('kembali', 'Kembali')}${tbl('batal', 'Batal')}`);
                y.querySelector('[data-a=lagi]').onclick = () => ambilDariNadine(noSt);
                y.querySelector('[data-a=kembali]').onclick = () => awal();
                y.querySelector('[data-a=batal]').onclick = () => k.tutup();
            }
        };
        const setelahFile = (f, d) => {
            file = f; dnp = d;
            const idxSama = cands.map((c, i) => c.sama ? i : -1).filter(i => i >= 0), pool = idxSama.length ? idxSama : cands.map((c, i) => i);
            const m0 = cocokkan(d.orang, pool.map(i => cands[i])); peta = m0.map(v => v === null ? null : pool[v]);
            tinjau();
        };
        async function ppkBawaan() {
            try {
                await waitSupabaseAuthReady();
                let { data, error } = await sb.from('pejabat').select('ppk_nama,ppk_nip').eq('kantor_id', getKantorAktif()).maybeSingle();
                if (error && /kantor_id/i.test(error.message || '')) ({ data } = await sb.from('pejabat').select('ppk_nama,ppk_nip').eq('id', 'main').maybeSingle());
                return { nama: (data && data.ppk_nama) || '', nip: String((data && data.ppk_nip) || '').replace(/\D/g, '') };
            } catch (e) { return { nama: '', nip: '' }; }
        }
        // DNP belum ber-TTE: stempel nomor ST, TTE lewat Satu Kemenkeu (ekstensi), lalu lanjut seperti DNP yang diunggah manual.
        const layarTte = (f, d, pesanGalat, teksAsal) => {
            const T = window.saktiTte;
            const stAwal = T.ambilNoSt(row.C) || cands.map(c => T.ambilNoSt(c.uraian)).find(Boolean) || '';
            const x = k.isi(`<div style="font-weight:600;margin-bottom:4px">DNP ini belum punya tanda tangan digital (DS)</div>
                <div style="font-size:13px;color:#334155">No. Dok <b>${esc(d.noDok)}</b> · ${d.orang.length} pejabat · Total <b>${rp(d.total)}</b></div>
                ${pesanGalat ? `<div style="margin-top:8px;padding:8px;border-radius:8px;background:#fef2f2;color:#991b1b;font-size:12.5px">${esc(pesanGalat)}</div>` : ''}
                <div style="margin-top:10px;font-size:13px;color:#334155">Pilih jalan: <b>TTE otomatis</b> (ekstensi mengerjakan langkah di Satu Kemenkeu: unggah, TTE, tambah PPK, unduh), atau <b>lanjut tanpa TTE</b> bila file yang diunggah sudah final / TTE dikerjakan manual.</div>
                <label style="display:block;margin-top:10px;font-size:12px;color:#475569">Nomor ST (distempel di kanan atas halaman 1; nama dokumen jadi "DNP &lt;nomor ST&gt;")</label>
                <input id="tt-st" type="text" value="${esc(stAwal)}" placeholder="ST-2162/KNL.1401/2026" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">
                <label style="display:block;margin-top:8px;font-size:12px;color:#475569">Nama PPK sebagai penandatangan (pegawai internal; bisa diubah)</label>
                <input id="tt-ppk" type="text" placeholder="memuat dari Pengaturan > Pejabat..." style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">
                <label style="display:block;margin-top:8px;font-size:12px;color:#475569">PIN TTE</label>
                <input id="tt-pin" type="password" autocomplete="new-password" inputmode="numeric" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">
                <div style="font-size:11px;color:#64748b;margin-top:3px">PIN hanya dikirim ke ekstensi untuk proses ini. Tidak disimpan dan tidak dicatat di log. Bila PIN salah, proses berhenti dan tidak mencoba ulang sendiri.</div>
                ${tbl('tte', 'TTE otomatis')}${tbl('tanpa', 'Lanjut tanpa TTE')}${tbl('ulang', 'Ganti file')}${tbl('batal', 'Batal')}`);
            let ppkAsli = { nama: '', nip: '' };
            ppkBawaan().then(n => { ppkAsli = n; const el = x.querySelector('#tt-ppk'); if (el && !el.value) { el.value = n.nama; if (!n.nama) el.placeholder = 'Ketik nama PPK persis seperti di Satu Kemenkeu'; } });
            x.querySelector('[data-a=batal]').onclick = () => k.tutup();
            x.querySelector('[data-a=ulang]').onclick = () => { dnp = null; file = null; awal(); };
            x.querySelector('[data-a=tanpa]').onclick = () => setelahFile(f, d);
            x.querySelector('[data-a=tte]').onclick = async () => {
                const noSt = x.querySelector('#tt-st').value.replace(/\s+/g, ''), ppk = x.querySelector('#tt-ppk').value.trim(), pin = x.querySelector('#tt-pin').value;
                if (!/^ST-\d+\/\S+\/\d{4}$/i.test(noSt)) { alert('Nomor ST belum benar. Contoh: ST-2162/KNL.1401/2026'); return; }
                if (!ppk) { alert('Nama PPK belum diisi.'); return; }
                if (!pin) { alert('PIN TTE belum diisi.'); return; }
                if (!(window.saktiTte)) { alert('Modul TTE belum termuat. Muat ulang halaman.'); return; }
                const baris = [];
                const tampil = (judul, ekstra) => k.isi(`<div style="font-weight:600;margin-bottom:6px">${judul}</div><div style="font-size:12.5px;color:#475569;line-height:1.5">${baris.map(esc).join('<br>')}</div>${ekstra || ''}`);
                const naik = (t) => { baris.push(t); tampil('TTE otomatis berjalan...', '<div style="margin-top:8px;font-size:11.5px;color:#64748b">Tab Satu Kemenkeu dibuka otomatis. Jangan menutup atau memakai tab itu sampai selesai; kembali ke SiMAB sendiri setelahnya.</div>'); };
                try {
                    naik('Menstempel nomor ' + noSt + ' di DNP...');
                    const asal = await f.arrayBuffer();
                    const sudahCap = String(teksAsal || '').replace(/\s+/g, '').toUpperCase().includes(noSt.toUpperCase());
                    if (sudahCap) naik('Nomor ST sudah tertera di DNP; tidak distempel ulang.');
                    const bytes = sudahCap ? new Uint8Array(asal) : await T.stempelNomorSt(asal, noSt);
                    naik('Mengirim ke ekstensi...');
                    const hasil = await T.jalankan({ pdf: bytes, noSt, ppk, ppkNip: ppk.toLowerCase() === String(ppkAsli.nama).toLowerCase() ? ppkAsli.nip : '', pin }, naik);
                    naik('Membaca hasil TTE...');
                    const fb = new File([hasil.pdf], 'DNP ' + noSt.replace(/[\/\\]/g, '_') + ' TTE.pdf', { type: 'application/pdf' });
                    const tb = await teksPdf(fb), db = parseDnp(tb);
                    if (!db.noDok || !db.orang.length) throw new Error('PDF hasil TTE tidak terbaca sebagai DNP (nomor dokumen / daftar pejabat tidak ditemukan). Unduh manual dari Satu Kemenkeu lalu pakai "Ganti file".');
                    if (db.noDok !== d.noDok) throw new Error('Nomor DNP di hasil TTE (' + db.noDok + ') berbeda dari DNP yang diunggah (' + d.noDok + ').');
                    if (!T.punyaDS(hasil.pdf) && !confirm('Hasil unduhan belum memuat tanda tangan digital (DS). Tetap pakai file ini?')) { layarTte(f, d, 'Dibatalkan: hasil unduhan belum memuat DS.', teksAsal); return; }
                    setelahFile(fb, db);
                } catch (err) {
                    const log = err && err.log ? err.log : '';
                    const y = k.isi(`<div style="font-weight:600;color:#b91c1c;margin-bottom:6px">TTE otomatis berhenti</div><div style="font-size:13px;color:#334155">${esc(err.message || err)}</div>
                        ${log ? `<pre id="tt-log" style="margin-top:8px;max-height:170px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;font-size:11px;white-space:pre-wrap">${esc(log)}</pre>` : ''}
                        <div style="font-size:11.5px;color:#64748b;margin-top:6px">Tab Satu Kemenkeu dibiarkan pada posisi terakhir. Bila langkah sebelumnya sudah jalan (mis. dokumen sudah terunggah), "Coba lagi" melanjutkan dari sana tanpa mengunggah ganda. Atau selesaikan manual lalu pakai "Ganti file".</div>
                        ${tbl('lagi', 'Coba lagi')}${log ? tbl('salin', 'Salin log') : ''}${tbl('ulang', 'Ganti file')}${tbl('batal', 'Batal')}`);
                    y.querySelector('[data-a=lagi]').onclick = () => layarTte(f, d, '', teksAsal);
                    y.querySelector('[data-a=ulang]').onclick = () => { dnp = null; file = null; awal(); };
                    y.querySelector('[data-a=batal]').onclick = () => k.tutup();
                    const sl = y.querySelector('[data-a=salin]'); if (sl) sl.onclick = () => { try { navigator.clipboard.writeText(log).then(() => { sl.textContent = 'Tersalin'; }); } catch (e2) { const ta = y.querySelector('#tt-log'); const r = document.createRange(); r.selectNodeContents(ta); const se = getSelection(); se.removeAllRanges(); se.addRange(r); } };
                }
            };
        };
        const tinjau = () => {
            const j = pref.jenis();
            const opsi = (sel) => '<option value="-1">— tidak ada —</option>' + cands.map((c, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(c.pelaksana)} · ${rp(c.jumlah)}</option>`).join('');
            const baris = dnp.orang.map((o, i) => `<tr data-i="${i}" style="border-top:1px solid #e2e8f0;vertical-align:top">
                <td style="padding:5px 4px"><b>${esc(o.nama)}</b><div style="font-size:11px;color:#64748b">NIP ${esc(o.nip)}</div></td>
                <td style="padding:5px 4px;white-space:nowrap">${esc(o.mulai)}${o.selesai && o.selesai !== o.mulai ? ' s.d. ' + esc(o.selesai) : ''}</td>
                <td style="padding:5px 4px;text-align:right;white-space:nowrap">${rp(o.jumlah)}</td>
                <td style="padding:5px 4px"><select data-pilih style="max-width:230px;font-size:12px;padding:3px;border:1px solid #cbd5e1;border-radius:6px">${opsi(peta[i] === null ? -1 : peta[i])}</select><div data-diff style="font-size:11px;margin-top:3px"></div></td>
                <td style="padding:5px 4px"><button type="button" data-hapus title="Keluarkan dari pengiriman ini (data kegiatan tidak dihapus)" style="padding:3px 9px;border:0;border-radius:6px;background:#fee2e2;color:#b91c1c;cursor:pointer;font-size:12px">Hapus</button></td></tr>`).join('');
            const terpakai = new Set(peta.filter(v => v !== null));
            const ekstra = cands.map((c, i) => ({ c, i })).filter(e => e.c.sama && !terpakai.has(e.i)).map(e => `<tr data-ekstra style="border-top:1px solid #e2e8f0;background:#fffbeb;vertical-align:top">
                <td style="padding:5px 4px;color:#92400e"><b>${esc(e.c.pelaksana)}</b><div style="font-size:11px">Satu ST di SiMAB, tidak ada di DNP: tidak ikut dikirim</div></td><td></td><td style="padding:5px 4px;text-align:right">${rp(e.c.jumlah)}</td><td style="padding:5px 4px;font-size:11px;color:#92400e">mis. sudah dibayar di periode lain</td>
                <td style="padding:5px 4px"><button type="button" data-hapus style="padding:3px 9px;border:0;border-radius:6px;background:#fee2e2;color:#b91c1c;cursor:pointer;font-size:12px">Hapus</button></td></tr>`).join('');
            const x = k.isi(`<div style="font-weight:600;margin-bottom:4px">Periksa DNP</div>
                <div style="font-size:13px;color:#334155">No. Dok <b>${esc(dnp.noDok)}</b> · ${esc(dnp.tanggal)} · ${dnp.orang.length} pejabat · Total <b>${rp(dnp.total)}</b></div>
                <div style="overflow:auto;max-height:260px;margin-top:8px"><table style="width:100%;border-collapse:collapse;font-size:12.5px"><thead><tr style="text-align:left;color:#64748b"><th style="padding:3px 4px">Di DNP</th><th>Tanggal</th><th style="text-align:right">Jumlah</th><th style="padding:3px 4px">Baris di SiMAB</th><th></th></tr></thead><tbody>${baris}${ekstra}</tbody></table></div>
                <label style="display:block;margin-top:8px;font-size:12px;color:#475569">Uraian di SAKTI (opsi 1 Salin Uraian SiMAB; menyesuaikan otomatis bila baris dihapus, bisa diubah)</label>
                <textarea id="pj-uraian" rows="3" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">${esc(buatUraian([], row))}</textarea>
                <div style="margin-top:8px;font-size:13px">Jenis Perintah Bayar:
                    <label style="margin-left:8px"><input type="radio" name="pjj" value="UP" ${j === 'UP' ? 'checked' : ''}> UP</label>
                    <label style="margin-left:8px"><input type="radio" name="pjj" value="TUP" ${j === 'TUP' ? 'checked' : ''}> TUP</label>
                    <label style="margin-left:8px"><input type="radio" name="pjj" value="LS"> LS</label></div>
                <div id="pj-ls-ket" style="display:none;margin-top:4px;font-size:11.5px;color:#0369a1">LS: dicatat lewat Pembayaran &gt; RUH Pembayaran &gt; Catat/Ubah SPP (Jenis SPP 200 &gt; 230 &gt; 237, Interkoneksi Tagihan, E-Perjadin). <b>{SPP}</b> dan <b>{TGL}</b> pada uraian diisi otomatis (nomor SPP berikutnya dan tanggal hari ini). Status kegiatan tidak diubah menjadi Terbayar; menunggu SP2D.</div>
                <label style="display:flex;gap:6px;align-items:flex-start;margin-top:8px;font-size:12px;color:#475569"><input id="pj-sesuai" type="checkbox" checked style="margin-top:2px"><span>Sesuaikan nama, jumlah, dan tanggal di SiMAB dengan isi DNP sebelum dikirim (selisih ditandai merah di atas).</span></label>
                <div id="pj-peringatan" style="margin-top:6px;font-size:12px;color:#b45309"></div>
                <div style="font-size:11px;color:#64748b;margin-top:4px">DNP juga diunggah sebagai dokumen semua baris yang ikut (menggantikan dokumen lama bila ada). Status berubah <b>Terbayar</b> dan ditandai SAKTI setelah tersimpan di SAKTI.</div>
                ${tbl('kirim', 'Unggah & kirim ke SAKTI')}${tbl('ulang', 'Ganti file')}${tbl('batal', 'Batal')}`);
            const pilihan = () => [...x.querySelectorAll('tr[data-i]')].map(tr => { const v = +tr.querySelector('[data-pilih]').value; return { o: dnp.orang[+tr.dataset.i], c: v >= 0 ? cands[v] : null, tr }; });
            let uraianDiubah = false; x.querySelector('#pj-uraian').addEventListener('input', () => { uraianDiubah = true; });
            const hitung = () => {
                const ps = pilihan(); const pakai = {}; let dobel = false, tanpa = 0, jml = 0;
                ps.forEach(p => {
                    const d = p.tr.querySelector('[data-diff]'); const bs = [];
                    if (p.c) {
                        if (pakai[p.c.id]) dobel = true; pakai[p.c.id] = 1; jml += p.o.jumlah;
                        if (skorNama(p.o.nama, p.c.pelaksana) < 1 && tokens(p.o.nama).join(' ') !== tokens(p.c.pelaksana).join(' ')) bs.push('nama: "' + esc(p.c.pelaksana) + '" → "' + esc(p.o.nama) + '"');
                        if (p.c.jumlah !== p.o.jumlah) bs.push('jumlah: ' + rp(p.c.jumlah) + ' → ' + rp(p.o.jumlah));
                        if (p.o.mulai && String(p.c.mulai || '').slice(0, 10) !== p.o.mulai) bs.push('tanggal: ' + esc(String(p.c.mulai || '-').slice(0, 10)) + ' → ' + esc(p.o.mulai));
                    } else tanpa++;
                    d.style.color = bs.length ? '#b91c1c' : '#15803d';
                    d.innerHTML = p.c ? (bs.length ? bs.join('<br>') : '✓ sama dengan DNP') : '<span style="color:#b45309">belum ada baris di SiMAB</span>';
                });
                const w = [];
                if (dobel) w.push('Satu baris SiMAB dipilih untuk lebih dari satu pejabat.');
                if (tanpa) w.push(tanpa + ' pejabat belum punya baris di SiMAB; tambahkan dulu kegiatannya, atau lanjutkan hanya bila memang disengaja.');
                if (jml !== dnp.total && !tanpa) w.push('Jumlah baris terpilih (' + rp(jml) + ') berbeda dari total DNP (' + rp(dnp.total) + ').');
                x.querySelector('#pj-peringatan').innerHTML = w.map(esc).join('<br>');
                const ikutU = ps.filter(p => p.c).map(p => ({ c: p.c, nama: x.querySelector('#pj-sesuai') && x.querySelector('#pj-sesuai').checked ? p.o.nama : p.c.pelaksana }));
                const ls = (x.querySelector('input[name=pjj]:checked') || {}).value === 'LS'; x.querySelector('#pj-ls-ket').style.display = ls ? 'block' : 'none';
                if (!uraianDiubah) x.querySelector('#pj-uraian').value = ls ? buatUraianLS(ikutU, row) : buatUraian(ikutU, row);
                return { ps, dobel, tanpa };
            };
            x.querySelectorAll('[data-pilih]').forEach(s => s.onchange = hitung);
            x.querySelectorAll('[data-hapus]').forEach(b => b.onclick = () => { b.closest('tr').remove(); hitung(); });
            x.querySelector('#pj-sesuai').onchange = hitung; x.querySelectorAll('input[name=pjj]').forEach(rb => rb.onchange = hitung); hitung();
            x.querySelector('[data-a=batal]').onclick = () => k.tutup();
            x.querySelector('[data-a=ulang]').onclick = () => { dnp = null; file = null; awal(); };
            x.querySelector('[data-a=kirim]').onclick = async () => {
                const { ps, dobel, tanpa } = hitung();
                if (dobel) { alert('Satu baris SiMAB dipilih untuk lebih dari satu pejabat. Perbaiki dulu.'); return; }
                const ikut = ps.filter(p => p.c);
                if (!ikut.length) { alert('Belum ada baris SiMAB yang dipilih.'); return; }
                if (tanpa && !confirm(tanpa + ' pejabat di DNP belum punya baris di SiMAB. Tetap kirim? (SAKTI memakai total DNP penuh: ' + rp(dnp.total) + ')')) return;
                const urai = x.querySelector('#pj-uraian').value.trim(); if (!urai) { alert('Uraian kosong.'); return; }
                const jenis = x.querySelector('input[name=pjj]:checked').value; if (jenis !== 'LS') pref.setJenis(jenis);
                const sesuai = x.querySelector('#pj-sesuai').checked;
                const info = (t) => k.isi(`<div style="font-weight:600;margin-bottom:6px">Menyiapkan data</div><div style="color:#475569">${esc(t)}</div>`);
                try {
                    await waitSupabaseAuthReady();
                    if (sesuai) {
                        info('Menyesuaikan data SiMAB dengan DNP...');
                        for (const p of ikut) {
                            const isi = { pelaksana: p.o.nama, jumlah: p.o.jumlah };
                            if (p.o.mulai) isi.tgl_mulai = p.o.mulai; if (p.o.selesai) isi.tgl_selesai = p.o.selesai;
                            const { error } = await sb.from('kegiatan').update(isi).eq('id', p.c.id); if (error) throw new Error(error.message);
                        }
                    }
                    info('Mengunggah DNP ke Drive...');
                    const pertama = ikut[0].c, link = await window.kuitansiUnggah(file, { id: pertama.id, uraian: urai });
                    const lain = ikut.slice(1).map(p => p.c.id);
                    if (lain.length) { const { error } = await sb.from('kegiatan').update({ dokumen_link: link }).in('id', lain); if (error) throw new Error(error.message); }
                    semuaRows().forEach(r => { if (ikut.some(p => String(p.c.id) === String(r.A))) r.T = link; });
                } catch (e) { k.isi(`<div style="font-weight:600;color:#b91c1c;margin-bottom:6px">Gagal menyiapkan data</div><div style="color:#334155">${esc(e.message || e)}</div>${tbl('tutup', 'Tutup')}`).querySelector('[data-a=tutup]').onclick = () => k.tutup(); return; }
                k.tutup();
                const total = tanpa ? dnp.total : ikut.reduce((a, p) => a + p.o.jumlah, 0);
                kirimKegiatan({ id: ikut[0].c.id, mak: ikut[0].c.mak, uraian: urai, pelaksana: '', jenis, cara: jenis === 'LS' ? 'LS' : 'UP', jumlah: total,
                    perjadin: { noDok: dnp.noDok, total: dnp.total },
                    rincian: ikut.map(p => ({ id: p.c.id, mak: p.c.mak, jumlah: p.o.jumlah, uraian: p.c.uraian })) });
            };
        };
        awal();
    };
    window.__saktiParseDnp = parseDnp; window.__saktiCocokkan = cocokkan; window.__saktiSkor = skorNama;
})();
