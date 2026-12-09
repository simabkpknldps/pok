// Peta SAKTI (BETA, tahap 1): menyimpan daftar COA (per tahun anggaran) dan daftar supplier/rekanan SAKTI
// milik pengguna ini ke penyimpanan ekstensi (chrome.storage.local, hanya di komputer ini).
// Hanya MEMBACA: tidak pernah menekan Simpan/Hapus/Ubah. Dialog yang dibuka ditutup lewat Batal/Keluar.
(function () {
    const SK = self.__sk, R = self.__skRunner;
    if (!SK || !R) return;
    const { terlihat, bersih, kumpulTeks, tunggu } = SK;
    const KUNCI = 'petaSakti';
    let log = [], sibuk = false;
    const catat = (t) => { log.push(t); const el = document.getElementById('sk-pt-log'); if (el) { el.textContent = log.join('\n'); el.scrollTop = el.scrollHeight; } };
    const klik = (el) => { try { el.scrollIntoView({ block: 'center' }); } catch (e) { } ['mousedown', 'mouseup', 'click'].forEach(t => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); };
    async function sampai(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { const v = fn(); if (v) return v; await tunggu(150); } return null; }
    const dialogDengan = (re) => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => re.test(d.textContent));
    const tombolDi = (root, re) => [...root.querySelectorAll('button')].filter(terlihat).find(b => re.test(bersih(b.textContent, 40)) && !b.disabled);
    const TERLARANG = /^(simpan|hapus|ubah)$/i;
    async function tekan(root, re) {
        const b = tombolDi(root, re);
        if (!b) return false;
        if (TERLARANG.test(bersih(b.textContent, 40))) throw new Error('Tombol terlarang: ' + b.textContent);
        klik(b); return true;
    }
    async function simpanData(fn) {
        const o = await chrome.storage.local.get(KUNCI); const d = o[KUNCI] || { coa: {}, supplier: null };
        fn(d); await chrome.storage.local.set({ [KUNCI]: d }); return d;
    }
    async function bacaData() { const o = await chrome.storage.local.get(KUNCI); return o[KUNCI] || { coa: {}, supplier: null }; }
    function tahunTerdeteksi() { const m = (document.body.innerText || '').match(/Tahun\s*Anggaran\s*:?\s*(20\d{2})/i); return m ? Number(m[1]) : new Date().getFullYear(); }
    function satkerTerdeteksi() { const m = (document.body.innerText || '').match(/\b(\d{6})\.\d{3}\.\d{6}\./); return m ? m[1] : ''; }

    // Baca tabel (semua halaman) di dalam root. Mengembalikan { kolom, baris:[[...]] }
    async function bacaTabel(root, batasHal) {
        const kolom = [...root.querySelectorAll('thead th')].filter(terlihat).map(th => bersih(th.textContent, 40));
        const baris = []; let sebelumnya = '';
        const awal = root.querySelector('.ui-paginator-first:not(.ui-state-disabled)'); if (awal) { klik(awal); await tunggu(600); }
        for (let h = 0; h < (batasHal || 400); h++) {
            const pg = [...root.querySelectorAll('tbody tr')].filter(terlihat).map(tr => [...tr.cells].map(td => bersih(td.textContent, 120))).filter(c => c.join('').length && !/data kosong|tidak ada data/i.test(c.join(' ')));
            const ciri = pg.map(c => c.join('|')).join('#');
            if (!pg.length || ciri === sebelumnya) break; sebelumnya = ciri;
            baris.push(...pg);
            const nx = root.querySelector('.ui-paginator-next:not(.ui-state-disabled)'); if (!nx) break; klik(nx); await tunggu(550);
        }
        return { kolom, baris };
    }

    // ---------- Supplier ----------
    async function petakanSupplier() {
        catat('▶ Buka menu Bendahara > Referensi > Referensi Wajib Pajak');
        await R.bukaMenu([/^Bendahara$/i, /^Referensi$/i, /^Referensi\s+Wajib\s+Pajak/i]);
        await tunggu(1500);
        const cari = [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && /^\s*Cari\s*$/i.test(b.textContent));
        const adaTabel = () => [...document.querySelectorAll('table')].filter(terlihat).some(t => t.querySelector('tbody tr'));
        if (!adaTabel() && cari) { catat('  menekan Cari'); klik(cari); await tunggu(2000); }
        if (!(await sampai(adaTabel, 6000))) throw new Error('Tabel supplier tidak muncul. Judul halaman: "' + bersih(document.title, 50) + '". Kirim log ini.');
        const radios = [...document.querySelectorAll('p-radiobutton')].filter(terlihat).map(p => bersih(p.textContent, 30)).filter(Boolean);
        if (radios.length) catat('  pilihan jenis di halaman: ' + radios.join(' | '));
        const t = await bacaTabel(document, 600);
        catat('  kolom: ' + (t.kolom.join(' | ') || '?')); catat('  ' + t.baris.length + ' baris terbaca');
        if (!t.baris.length) throw new Error('Tidak ada baris supplier terbaca.');
        t.baris.slice(0, 3).forEach(b => catat('   - ' + b.join(' | ')));
        await simpanData(d => { d.supplier = { diambil: new Date().toISOString(), kolom: t.kolom, baris: t.baris }; });
        return t.baris.length + ' supplier disimpan';
    }

    // ---------- COA ----------
    const kodeDepan = (s) => { const m = String(s || '').match(/^\s*([A-Za-z0-9.]+)\s*[-–]/); return m ? m[1] : bersih(s, 12); };
    async function petakanCoa(tahun) {
        catat('▶ Buka halaman Mencatat Perintah Bayar');
        if (!(await R.pastikanHalaman({}))) throw new Error('Halaman Mencatat Perintah Bayar tidak terbuka. Buka manual lalu ulangi.');
        await tunggu(1200);
        const satker = satkerTerdeteksi(); catat('  kode satker terdeteksi: ' + (satker || '(belum terlihat, akan dicoba dari Kode COA)'));
        // 1. Tambah akun belanja
        let da = dialogDengan(/Input\/Ubah Akun Belanja/i);
        if (!da) {
            const teks = kumpulTeks(document), judul = teks.find(c => /^Detail Akun Belanja$/i.test(c.t));
            const tb = [...document.querySelectorAll('button')].filter(b => terlihat(b) && !b.closest('.ui-dialog') && /^\s*Tambah\s*$/i.test(b.textContent) && !b.disabled)
                .map(b => ({ b, y: b.getBoundingClientRect().top })).filter(o => !judul || o.y >= judul.y1 - 4).sort((p, q) => p.y - q.y)[0];
            if (!tb) throw new Error('Tombol Tambah di Detail Akun Belanja tidak ditemukan.');
            klik(tb.b); da = await sampai(() => dialogDengan(/Input\/Ubah Akun Belanja/i), 6000);
            if (!da) throw new Error('Dialog Input/Ubah Akun Belanja tidak terbuka.');
            await tunggu(800);
        }
        // 2. Daftar akun di dropdown
        const dd = da.querySelector('p-dropdown'); if (!dd) throw new Error('Dropdown Akun tidak ditemukan di dialog.');
        const kotak = dd.querySelector('.ui-dropdown') || dd;
        const bukaDd = async () => { klik(kotak); await tunggu(500); return [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li, .ui-dropdown-items li')].filter(terlihat); };
        const opsi = (await bukaDd()).map(li => bersih(li.textContent, 90)).filter(t => /^\d{6}/.test(t));
        klik(kotak); await tunggu(300);
        catat('  ' + opsi.length + ' akun belanja di dropdown: ' + opsi.slice(0, 8).map(t => t.slice(0, 6)).join(', ') + (opsi.length > 8 ? ', …' : ''));
        if (!opsi.length) throw new Error('Daftar akun kosong.');
        const hasil = {}; let total = 0;
        for (const akun of opsi) {
            const kd = akun.slice(0, 6);
            try {
                catat('▶ Akun ' + akun.slice(0, 60));
                da = dialogDengan(/Input\/Ubah Akun Belanja/i); if (!da) throw new Error('Dialog akun hilang.');
                const li = (await bukaDd()).find(x => bersih(x.textContent, 90) === akun); if (!li) throw new Error('Opsi akun tidak ditemukan.');
                klik(li); await tunggu(700);
                if (!(await tekan(da, /^Pendetailan$/i))) throw new Error('Tombol Pendetailan tidak tersedia setelah memilih akun.');
                const dp = await sampai(() => dialogDengan(/Pendetailan COA/i), 6000); if (!dp) throw new Error('Dialog Pendetailan COA tidak muncul.');
                await tunggu(800);
                let tc = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\.{2,}$/.test(bersih(b.textContent, 10)));
                if (!tc) { await tekan(dp, /^Tambah$/i); await tunggu(800); tc = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\.{2,}$/.test(bersih(b.textContent, 10))); }
                if (!tc) throw new Error('Tombol "..." Kode COA tidak ditemukan.');
                klik(tc);
                const cari = await sampai(() => dialogDengan(/Cari Detail COA/i), 6000); if (!cari) throw new Error('Popup Cari Detail COA tidak muncul.');
                await tunggu(1200);
                const t = await bacaTabel(cari, 300);
                catat('  ' + t.baris.length + ' detail COA; kolom: ' + t.kolom.join(' | '));
                // Cari kolom Item/Pagu dari urutan: kolom tersembunyi di depan (checkbox/nomor) dilewati lewat selisih panjang.
                const geser = Math.max(0, (t.baris[0] || []).length - t.kolom.length);
                hasil[kd] = { akun, kolom: t.kolom, geser, baris: t.baris };
                total += t.baris.length;
                await tekan(cari, /^(Batal|Tutup|Keluar)$/i); await tunggu(700);
                if (dialogDengan(/Cari Detail COA/i)) { const x = dialogDengan(/Cari Detail COA/i).querySelector('.ui-dialog-titlebar-close'); if (x) { klik(x); await tunggu(500); } }
                const dp2 = dialogDengan(/Pendetailan COA/i); if (dp2) { await tekan(dp2, /^Keluar$/i); await tunggu(700); }
                await simpanData(d => { d.coa[tahun] = d.coa[tahun] || { akun: {} }; d.coa[tahun].satker = satker || d.coa[tahun].satker || ''; d.coa[tahun].diambil = new Date().toISOString(); d.coa[tahun].akun[kd] = hasil[kd]; });
            } catch (e) {
                catat('  ✗ ' + e.message + ' (akun ini dilewati)');
                for (let i = 0; i < 3; i++) { const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat); const top = dlg[dlg.length - 1]; if (!top || /Input\/Ubah Akun Belanja/i.test(top.textContent)) break; if (!(await tekan(top, /^(Batal|Keluar|Tutup)$/i))) { const x = top.querySelector('.ui-dialog-titlebar-close'); if (x) klik(x); } await tunggu(600); }
            }
        }
        da = dialogDengan(/Input\/Ubah Akun Belanja/i); if (da) { await tekan(da, /^Batal$/i); await tunggu(600); }
        if (!total) throw new Error('Tidak ada detail COA terbaca. Kirim log ini.');
        return total + ' detail COA dari ' + Object.keys(hasil).length + ' akun disimpan untuk tahun ' + tahun;
    }

    // ---------- Antarmuka ----------
    function panel() {
        const lama = document.getElementById('sk-pt'); if (lama) { lama.remove(); return; }
        const w = document.createElement('div'); w.id = 'sk-pt';
        w.style.cssText = 'position:fixed;right:12px;bottom:44px;z-index:2147483646;width:440px;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:12px;font:12px sans-serif;color:#111;box-shadow:0 10px 30px rgba(0,0,0,.25)';
        let ver = '?'; try { ver = chrome.runtime.getManifest().version; } catch (e) { }
        const jd = document.createElement('b'); jd.textContent = 'Peta SAKTI (beta) - v' + ver;
        const ket = document.createElement('div'); ket.style.cssText = 'color:#475569;margin:4px 0 6px'; ket.textContent = 'Hanya membaca. Data disimpan di ekstensi ini, di komputer ini.';
        const baris1 = document.createElement('div'); baris1.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:6px';
        const lbl = document.createElement('span'); lbl.textContent = 'Tahun anggaran:';
        const th = document.createElement('input'); th.type = 'number'; th.value = tahunTerdeteksi(); th.style.cssText = 'width:80px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:6px';
        baris1.append(lbl, th);
        const ring = document.createElement('div'); ring.style.cssText = 'font-size:11px;color:#334155;margin-bottom:6px';
        const lg = document.createElement('pre'); lg.id = 'sk-pt-log'; lg.style.cssText = 'height:190px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;margin:6px 0;white-space:pre-wrap;font:11px monospace'; lg.textContent = log.join('\n');
        const gaya = 'padding:6px 12px;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        const mk = (t, warna, fn) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = gaya + ';background:' + warna; b.onclick = fn; return b; };
        async function segarkan() { const d = await bacaData(); const th2 = Object.entries(d.coa || {}).map(([t, v]) => t + ': ' + Object.keys(v.akun || {}).length + ' akun, ' + Object.values(v.akun || {}).reduce((n, a) => n + a.baris.length, 0) + ' detail').join('; ');
            ring.textContent = 'Tersimpan - COA: ' + (th2 || 'belum ada') + ' | Supplier: ' + (d.supplier ? d.supplier.baris.length + ' (' + d.supplier.diambil.slice(0, 10) + ')' : 'belum ada'); }
        async function jalan(tombol, fn) {
            if (sibuk) return; sibuk = true; tombol.disabled = true; log = []; lg.textContent = '';
            try { const r = await fn(); catat('\n■ Selesai: ' + r); } catch (e) { catat('\n■ BERHENTI (v' + ver + '): ' + e.message); }
            sibuk = false; tombol.disabled = false; segarkan();
        }
        const bS = mk('Petakan supplier', '#16a34a', () => jalan(bS, petakanSupplier));
        const bC = mk('Petakan COA', '#0071e3', () => jalan(bC, () => petakanCoa(Number(th.value) || tahunTerdeteksi())));
        const bL = mk('Salin log', '#64748b', () => { const t = document.createElement('textarea'); t.value = lg.textContent; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); bL.textContent = 'Tersalin'; } catch (e) { } t.remove(); });
        const bT = mk('Tutup', '#94a3b8', () => w.remove());
        const bar = document.createElement('div'); bar.append(bS, bC, bL, bT);
        w.append(jd, ket, baris1, ring, lg, bar); document.body.appendChild(w); segarkan();
    }
    const tb = document.createElement('button');
    tb.textContent = 'SiMAB: peta SAKTI'; tb.style.cssText = 'position:fixed;left:8px;bottom:64px;z-index:2147483000;padding:5px 10px;font:11px sans-serif;background:#7c3aed;color:#fff;border:0;border-radius:8px;opacity:.85;cursor:pointer';
    tb.onclick = panel;
    if (document.body) document.body.appendChild(tb);
    self.__skPeta = { bacaData, petakanSupplier, petakanCoa };
})();
