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
    // Daftar COA SAKTI bergantung pada Sumber Dana, Aktifitas dan KRO yang dipilih di form. Karena itu pemetaan dilakukan
    // di form Rekam yang SUDAH Anda siapkan (Jenis, Sumber Dana, Program terisi sampai Aktifitas aktif), lalu ekstensi
    // memutar semua Aktifitas x KRO yang ada, dan di tiap kombinasi semua Akun.
    const ddLabel = (el) => bersih((el.querySelector('.ui-dropdown-label') || {}).textContent || '', 90);
    function cariDd(re, root) {
        const teks = kumpulTeks(root || document);
        return [...(root || document).querySelectorAll('p-dropdown')].filter(terlihat).find(el => re.test(SK.labelGeo(el.querySelector('input') || el, teks) || ''));
    }
    const ddMati = (el) => !!(el.querySelector('.ui-dropdown.ui-state-disabled') || (el.querySelector('input') || {}).disabled);
    async function opsiDd(el) {
        const kotak = el.querySelector('.ui-dropdown') || el;
        klik(kotak); await tunggu(500);
        const li = [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li, .ui-dropdown-items li')].filter(terlihat);
        return { kotak, li, teks: li.map(x => bersih(x.textContent, 90)) };
    }
    async function pilihOpsi(el, teks) {
        const o = await opsiDd(el); const i = o.teks.indexOf(teks);
        if (i < 0) { klik(o.kotak); throw new Error('Opsi "' + teks.slice(0, 40) + '" tidak ada.'); }
        klik(o.li[i]); await tunggu(900);
    }
    async function bacaOpsi(el) { const o = await opsiDd(el); klik(o.kotak); await tunggu(300); return o.teks.filter(t => t && !/^--/.test(t)); }

    const ringkasForm = () => ['Sumber Dana', 'Program', 'Aktifitas', '^KRO$', '^Lokasi$'].map(n => { const e = cariDd(new RegExp(n, 'i')); return n.replace(/[\^$]/g, '') + '=' + (e ? ddLabel(e).slice(0, 32) + (ddMati(e) ? ' [nonaktif]' : '') : '(tidak ada)'); }).join(' | ');
    async function bukaDialogAkun() {
        let da = dialogDengan(/Input\/Ubah Akun Belanja/i);
        if (da) return da;
        const tb = [...document.querySelectorAll('button')].filter(b => terlihat(b) && !b.closest('.ui-dialog') && /^\s*Tambah\s*$/i.test(b.textContent))
            .map(b => ({ b, y: b.getBoundingClientRect().top })).sort((p, q) => p.y - q.y)[0];
        if (!tb) throw new Error('Tombol Tambah (Detail Akun Belanja) tidak ditemukan.');
        if (tb.b.disabled) throw new Error('Tombol Tambah masih nonaktif (Aktifitas/KRO/Lokasi belum lengkap).');
        klik(tb.b); da = await sampai(() => dialogDengan(/Input\/Ubah Akun Belanja/i), 6000);
        if (!da) throw new Error('Dialog Input/Ubah Akun Belanja tidak terbuka.');
        await tunggu(800);
        return da;
    }
    async function petakanAkunDiForm(konteks, hasil, tahun, satker, pulihkan) {
        let da = await bukaDialogAkun(), daftar = [];
        for (let coba = 0; coba < 3; coba++) {
            const dd = da.querySelector('p-dropdown'); if (!dd) throw new Error('Dropdown Akun tidak ditemukan di dialog.');
            daftar = (await bacaOpsi(dd)).filter(t => /^\d{6}/.test(t));
            if (daftar.length) break;
            catat('  akun kosong (percobaan ' + (coba + 1) + '); form: ' + ringkasForm());
            await tekan(da, /^Batal$/i); await tunggu(1500);
            if (coba === 1 && pulihkan) { catat('  membangun ulang form dari Rekam…'); await pulihkan(); }
            da = await bukaDialogAkun();
        }
        catat('  ' + daftar.length + ' akun: ' + daftar.slice(0, 6).map(t => t.slice(0, 6)).join(', ') + (daftar.length > 6 ? ', …' : ''));
        let n = 0;
        for (const akun of daftar) {
            const kd = akun.slice(0, 6);
            try {
                da = dialogDengan(/Input\/Ubah Akun Belanja/i); if (!da) throw new Error('Dialog akun hilang.');
                await pilihOpsi(da.querySelector('p-dropdown'), akun);
                if (!(await tekan(da, /^Pendetailan$/i))) throw new Error('Tombol Pendetailan tidak tersedia.');
                const dp = await sampai(() => dialogDengan(/Pendetailan COA/i) || peringatanAda(), 6000);
                { const msg = await tutupPeringatan(); if (msg) { catat('   ' + kd + ': SAKTI: ' + msg); continue; } }
                if (!dp) throw new Error('Dialog Pendetailan COA tidak muncul.');
                await tunggu(800);
                const cariTb = () => [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\.{2,}$/.test(bersih(b.textContent, 10)));
                let tc = cariTb(); if (!tc) { await tekan(dp, /^Tambah$/i); await tunggu(800); tc = cariTb(); }
                if (!tc) throw new Error('Tombol "..." Kode COA tidak ditemukan.');
                klik(tc);
                const cari = await sampai(() => dialogDengan(/Cari Detail COA/i), 6000); if (!cari) throw new Error('Popup Cari Detail COA tidak muncul.');
                await tunggu(1200);
                const t = await bacaTabel(cari, 300);
                catat('   ' + kd + ': ' + t.baris.length + ' detail');
                const kunci = [konteks.sumberDana, konteks.aktifitas, konteks.kro].map(x => String(x).split(/\s+-\s+/)[0].trim()).join('|') + '#' + kd;
                hasil[kunci] = { akun, konteks, kolom: t.kolom, geser: Math.max(0, (t.baris[0] || []).length - t.kolom.length), baris: t.baris };
                n += t.baris.length;
                await tekan(cari, /^(Batal|Tutup|Keluar)$/i); await tunggu(700);
                const c2 = dialogDengan(/Cari Detail COA/i); if (c2) { const x = c2.querySelector('.ui-dialog-titlebar-close'); if (x) { klik(x); await tunggu(500); } }
                const dp2 = dialogDengan(/Pendetailan COA/i); if (dp2) { await tekan(dp2, /^Keluar$/i); await tunggu(700); }
                await simpanData(d => { d.coa[tahun] = d.coa[tahun] || { akun: {} }; d.coa[tahun].satker = satker || d.coa[tahun].satker || ''; d.coa[tahun].diambil = new Date().toISOString(); d.coa[tahun].akun[kunci] = hasil[kunci]; });
            } catch (e) {
                catat('   ✗ ' + kd + ': ' + e.message); try { await tutupPeringatan(); } catch (e2) { }
                for (let i = 0; i < 3; i++) { const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat); const top = dlg[dlg.length - 1]; if (!top || /Input\/Ubah Akun Belanja/i.test(top.textContent)) break; if (!(await tekan(top, /^(Batal|Keluar|Tutup)$/i))) { const x = top.querySelector('.ui-dialog-titlebar-close'); if (x) klik(x); } await tunggu(600); }
            }
        }
        da = dialogDengan(/Input\/Ubah Akun Belanja/i); if (da) { await tekan(da, /^Batal$/i); await tunggu(700); }
        return n;
    }

    const peringatanAda = () => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => /Peringatan|Informasi|Kesalahan|Konfirmasi/i.test(bersih((d.querySelector('.ui-dialog-title') || {}).textContent, 40)) && !/Pendetailan COA|Input\/Ubah Akun|Cari Detail COA/i.test(bersih((d.querySelector('.ui-dialog-title') || {}).textContent, 60)));
    async function tutupPeringatan() {
        const d = peringatanAda(); if (!d) return '';
        const isi = bersih(d.textContent, 140).replace(/^.*?(Peringatan|Informasi|Kesalahan|Konfirmasi)\s*/i, '');
        const b = tombolDi(d, /^(Oke|OK|Ya|Tutup)$/i); if (b) { klik(b); await tunggu(700); }
        return isi;
    }
    async function siapkanForm() {
        // Siapkan form sendiri bila masih terkunci: Rekam -> Jenis (pilihan pertama bila kosong) -> Sumber Dana -> dropdown lain (pilihan pertama).
        // Form ini TIDAK pernah disimpan; di akhir proses tombol Batal ditekan.
        if (!cariDd(/Sumber Dana/i) || ddMati(cariDd(/Sumber Dana/i))) {
            const rekam = [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && /^\s*Rekam\s*$/i.test(b.textContent));
            if (!rekam) throw new Error('Tombol Rekam tidak ditemukan dan form terkunci.');
            if (!rekam.disabled) { catat('▶ Menekan Rekam (form baru, tidak akan disimpan)'); klik(rekam); await tunggu(1500); }
            const radios = [...document.querySelectorAll('p-radiobutton')].filter(terlihat).filter(p => (p.querySelector('input') || {}).name === 'rbJenisPerintahBayar');
            if (radios.length && !radios.some(p => p.querySelector('input').checked)) { catat('  memilih Jenis: ' + bersih(radios[0].textContent, 20)); klik(radios[0].querySelector('.ui-radiobutton-box') || radios[0]); await tunggu(900); }
            if (!(await sampai(() => { const e = cariDd(/Sumber Dana/i); return e && !ddMati(e); }, 6000))) throw new Error('Sumber Dana tetap terkunci setelah Rekam. Pilih Jenis manual lalu ulangi.');
        }
        {
            const sdEl = cariDd(/Sumber Dana/i);
            if (/^--/.test(ddLabel(sdEl))) {
                const pil = (await bacaOpsi(sdEl)); const target = pil.find(t => /^\s*RM\b/i.test(t)) || pil[0];
                if (!target) throw new Error('Tidak ada pilihan Sumber Dana.');
                catat('  Sumber Dana: ' + target); await pilihOpsi(cariDd(/Sumber Dana/i), target);
            }
            for (const nama of ['KPPN', 'Cara Penarikan', 'No\\. ?Register', 'Program']) {
                await sampai(() => { const e = cariDd(new RegExp(nama, 'i')); return e && (!ddMati(e) || !/^--/.test(ddLabel(e))); }, 4000);
                const e = cariDd(new RegExp(nama, 'i'));
                if (e && !ddMati(e) && /^--/.test(ddLabel(e))) { const o = await bacaOpsi(e); if (o.length) { catat('  ' + nama.replace(/\\/g, '') + ': ' + o[0].slice(0, 50)); await pilihOpsi(cariDd(new RegExp(nama, 'i')), o[0]); } }
            }
            await sampai(() => { const e = cariDd(/Aktifitas/i); return e && !ddMati(e); }, 6000);
        }
        // SAKTI menolak Tambah akun bila "SPBy" (Tanggal Perintah Bayar / Uraian) belum diisi. Isi sementara; form tidak disimpan.
        try {
            const d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
            const fTgl = await R.isiTeks(/Tanggal Perintah Bayar/i, R.tglSakti(iso), 'kalender', document).then(f => f.inp.value, e => 'gagal: ' + e.message);
            catat('  Tanggal Perintah Bayar: ' + fTgl);
        } catch (e) { catat('  tanggal dilewati: ' + e.message); }
        try {
            const tas = [...document.querySelectorAll('textarea')].filter(x => terlihat(x) && !x.closest('.ui-dialog') && !x.disabled && !x.readOnly && !x.value.trim());
            const u = tas.find(x => /^Uraian/i.test(bersih(SK.labelGeo(x, kumpulTeks(document)) || '', 30)));
            if (u) { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; u.focus(); set.call(u, 'Pemetaan COA (tidak disimpan)'); ['input', 'change', 'blur'].forEach(t => u.dispatchEvent(new Event(t, { bubbles: true }))); catat('  Uraian diisi sementara'); }
        } catch (e) { catat('  uraian dilewati: ' + e.message); }
    }
    async function petakanCoa(tahun) {
        if (!/Mencatat Perintah Bayar/i.test(document.title) && !document.body.innerText.includes('Detail Perintah Bayar')) {
            catat('▶ Buka halaman Mencatat Perintah Bayar');
            if (!(await R.pastikanHalaman({}))) throw new Error('Halaman Mencatat Perintah Bayar tidak terbuka. Buka manual lalu ulangi.');
            await tunggu(1200);
        }
        const satker = satkerTerdeteksi();
        await siapkanForm();
        const sd = cariDd(/Sumber Dana/i), akt = cariDd(/Aktifitas/i);
        const ringkas = () => ['Sumber Dana', 'KPPN', 'Program', 'Aktifitas', 'KRO', 'Lokasi'].map(n => { const e = cariDd(new RegExp(n, 'i')); return n + '=' + (e ? ddLabel(e) + (ddMati(e) ? ' [nonaktif]' : '') : '(tidak ada)'); }).join(' | ');
        catat('  isian form: ' + ringkas());
        if (!akt || ddMati(akt)) throw new Error('Dropdown Aktifitas belum aktif. Siapkan dulu form: tekan Rekam, pilih Jenis, Sumber Dana dan Program sampai Aktifitas bisa dipilih, lalu ulangi.');
        const sumberDana = sd ? ddLabel(sd) : '?';
        const hasil = {}; let total = 0, kombinasi = 0;
        const progEl0 = cariDd(/Program/i);
        const progList = progEl0 && !ddMati(progEl0) ? await bacaOpsi(progEl0) : [''];
        catat('▶ ' + progList.length + ' program: ' + progList.map(t => t.slice(0, 9)).join(', '));
        for (const prog of progList) {
        try {
        if (prog) { await pilihOpsi(cariDd(/Program/i), prog); await sampai(() => { const e = cariDd(/Aktifitas/i); return e && !ddMati(e); }, 6000); }
        const aktEl = cariDd(/Aktifitas/i); if (!aktEl || ddMati(aktEl)) throw new Error('Aktifitas tidak aktif setelah memilih program.');
        const aktList = await bacaOpsi(aktEl);
        catat('▶ Program ' + (prog || '-').slice(0, 40) + ': ' + aktList.length + ' aktifitas (sumber dana "' + sumberDana + '")');
        for (const a of aktList) {
            try {
                await pilihOpsi(cariDd(/Aktifitas/i), a);
                let kroEl = cariDd(/^KRO$/i);
                if (!kroEl) throw new Error('Dropdown KRO tidak ada.');
                if (ddMati(kroEl)) { await sampai(() => !ddMati(cariDd(/^KRO$/i)), 3000); kroEl = cariDd(/^KRO$/i); }
                const kroList = ddMati(kroEl) ? [] : await bacaOpsi(kroEl);
                catat('▶ Aktifitas ' + a.slice(0, 50) + ': ' + kroList.length + ' KRO');
                for (const k of kroList) {
                    try {
                        await pilihOpsi(cariDd(/^KRO$/i), k);
                        for (let t = 0; t < 3; t++) {
                            await sampai(() => { const l = cariDd(/^Lokasi$/i); return l && !ddMati(l); }, 4000);
                            const lok = cariDd(/^Lokasi$/i);
                            if (!lok || ddMati(lok) || /\d/.test(ddLabel(lok))) break;
                            const lo = await bacaOpsi(lok); if (lo.length) { await pilihOpsi(cariDd(/^Lokasi$/i), lo[0]); await tunggu(600); }
                        }
                        catat(' ▶ KRO ' + k.slice(0, 50) + ' | ' + ringkasForm());
                        kombinasi++;
                        const pulihkan = async () => {
                            const bt = [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && /^\s*Batal\s*$/i.test(b.textContent) && !b.disabled);
                            if (bt) { klik(bt); await tunggu(900); const dl = [...document.querySelectorAll('.ui-dialog')].filter(terlihat).pop(); const y = dl && tombolDi(dl, /^(Ya|Ok|Yes)$/i); if (y) { klik(y); await tunggu(700); } }
                            await tunggu(1200); await siapkanForm();
                            if (prog) { await pilihOpsi(cariDd(/Program/i), prog); await sampai(() => { const e = cariDd(/Aktifitas/i); return e && !ddMati(e); }, 6000); }
                            await pilihOpsi(cariDd(/Aktifitas/i), a); await sampai(() => { const e = cariDd(/^KRO$/i); return e && !ddMati(e); }, 5000);
                            await pilihOpsi(cariDd(/^KRO$/i), k);
                            for (let t = 0; t < 3; t++) { await sampai(() => { const l = cariDd(/^Lokasi$/i); return l && !ddMati(l); }, 4000); const lk = cariDd(/^Lokasi$/i); if (!lk || ddMati(lk) || /\d/.test(ddLabel(lk))) break; const lo = await bacaOpsi(lk); if (lo.length) { await pilihOpsi(cariDd(/^Lokasi$/i), lo[0]); await tunggu(600); } }
                            await tunggu(1500);
                        };
                        total += await petakanAkunDiForm({ sumberDana, program: prog, aktifitas: a, kro: k }, hasil, tahun, satker, pulihkan);
                    } catch (e) { catat('  ✗ KRO ' + k.slice(0, 30) + ': ' + e.message); }
                }
            } catch (e) { catat('✗ Aktifitas ' + a.slice(0, 30) + ': ' + e.message); }
        }
        } catch (e) { catat('✗ Program ' + (prog || '-').slice(0, 30) + ': ' + e.message); }
        }
        try { const bt = [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && /^\s*Batal\s*$/i.test(b.textContent) && !b.disabled); if (bt) { klik(bt); await tunggu(800); const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat).pop(); if (dlg) { const y = tombolDi(dlg, /^(Ya|Ok|Yes)$/i); if (y) klik(y); } } } catch (e) { }
        if (!total) throw new Error('Tidak ada detail COA terbaca. Kirim log ini.');
        return total + ' detail COA, ' + kombinasi + ' kombinasi Aktifitas/KRO, ' + Object.keys(hasil).length + ' entri akun, tahun ' + tahun + ', sumber dana ' + sumberDana + '. Ulangi dengan sumber dana lain bila perlu.';
    }

    // ---------- Impor FA Detail (Excel "Laporan Ketersediaan Dana Detail") ----------
    // Kolom (0-based) pada laporan: 1 = Program/Kegiatan, 2 = KRO/RO, 4 = Komponen, 5 = Subkomponen, 7 = Akun, 13 = Item ("000001. uraian"),
    // 16 = Pagu Revisi, 24/25 = Realisasi s.d. periode, 29-31 = Sisa anggaran.
    function bacaFaDetail(buf) {
        if (typeof XLSX === 'undefined') throw new Error('Pembaca Excel tidak termuat. Perbarui ekstensi lalu F5 tab SAKTI.');
        const wb = XLSX.read(buf, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const baris = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
        const teks = (v) => (v == null ? '' : String(v).trim());
        const angka = (v) => (typeof v === 'number' ? v : null);
        let tahun = 0, kl = '', es1 = '', satker = '', namaSatker = '';
        for (const r of baris.slice(0, 12)) {
            const j = teks(r[0]);
            const m = j.match(/TA\s*(20\d{2})/i); if (m && !tahun) tahun = Number(m[1]);
            if (/^Kementerian/i.test(j)) kl = teks(r[14]);
            else if (/^Unit Organisasi/i.test(j)) es1 = teks(r[14]);
            else if (/^Satuan Kerja/i.test(j)) { satker = teks(r[14]); namaSatker = teks(r[15]); }
        }
        if (!tahun || !satker) throw new Error('Ini bukan laporan FA Detail yang dikenali (judul "LAPORAN KETERSEDIAAN DANA DETAIL TA ...", Kementerian, Unit Organisasi, Satuan Kerja tidak ditemukan).');
        let program = '', kegiatan = '', kro = '', ro = '', komp = '', sub = '', akun = '', akunNama = '';
        const item = [];
        for (const r of baris) {
            if (/^JUMLAH/i.test(teks(r[0])) || /^\*/.test(teks(r[1]))) continue;
            const c1 = teks(r[1]), c2 = teks(r[2]), c4 = teks(r[4]), c5 = teks(r[5]), c7 = teks(r[7]), c13 = teks(r[13]);
            if (c1) { if (c1.includes('.')) { kegiatan = c1; kro = ''; ro = ''; komp = ''; sub = ''; akun = ''; } else { program = c1; kegiatan = ''; } continue; }
            if (c2) { if (c2.includes('.')) { ro = c2; komp = ''; sub = ''; akun = ''; } else { kro = c2; ro = ''; } continue; }
            if (c4) { komp = c4; sub = ''; akun = ''; continue; }
            if (c5) { sub = c5; akun = ''; continue; }
            if (/^\d{6}$/.test(c7)) { akun = c7; akunNama = teks(r[12]); continue; }
            const m = c13.match(/^(\d{6})\.\s*(.*)$/);
            if (m && akun) {
                const nilai = (idx) => { for (const i of idx) { const v = angka(r[i]); if (v != null) return v; } return 0; };
                const sisaIdx = [31, 30, 29, 32]; let sisa = null; for (const i of sisaIdx) { const v = angka(r[i]); if (v != null) { sisa = v; break; } }
                const pre = [kl, es1, program].join('.');
                item.push({
                    kunci: [satker, pre + '.' + kegiatan.replace(/^[^.]*\./, '') + '.' + ro, komp, sub, akun, m[1]].join('|'),
                    program: pre, kegiatan: pre + '.' + kegiatan.replace(/^[^.]*\./, ''), kro: kro, ro: ro, komponen: komp, subkomponen: sub,
                    akun, akunNama, item: m[1], uraian: m[2], pagu: nilai([16, 17]), realisasi: nilai([24, 25]), sisa: sisa == null ? 0 : sisa
                });
            }
        }
        if (!item.length) throw new Error('Tidak ada baris item yang terbaca dari file ini.');
        const ada = new Set(), unik = item.filter(x => { if (ada.has(x.kunci)) return false; ada.add(x.kunci); return true; });
        return { tahun, satker, namaSatker, kl, es1, item: unik, duplikat: item.length - unik.length };
    }
    async function imporFaDetail(file) {
        const hasil = bacaFaDetail(await file.arrayBuffer());
        await simpanData(d => {
            d.fa = d.fa || {};
            d.fa[hasil.tahun] = { satker: hasil.satker, namaSatker: hasil.namaSatker, diambil: new Date().toISOString(), namaBerkas: file.name, item: hasil.item };
        });
        const akun = new Set(hasil.item.map(x => x.akun)), kroSet = new Set(hasil.item.map(x => x.kegiatan + '.' + x.kro));
        return { ...hasil, jumlahAkun: akun.size, jumlahKro: kroSet.size };
    }
    const ringkasData = async () => {
        const d = await bacaData();
        const fa = Object.entries(d.fa || {}).map(([t, v]) => t + ': ' + v.item.length + ' item (' + v.satker + ', ' + (v.diambil || '').slice(0, 10) + ')').join('; ');
        const coa = Object.entries(d.coa || {}).map(([t, v]) => t + ': ' + Object.keys(v.akun || {}).length + ' entri').join('; ');
        return { fa: fa || 'belum ada', coa: coa || 'belum ada', supplier: d.supplier ? d.supplier.baris.length + ' supplier (' + (d.supplier.diambil || '').slice(0, 10) + ')' : 'belum ada' };
    };
    self.__skPeta = { bacaData, petakanSupplier, petakanCoa, imporFaDetail, bacaFaDetail, ringkasData, catat, tahunTerdeteksi, ambilLog: () => log.join('\n'), mulai: () => { log = []; const el = document.getElementById('sk-pt-log'); if (el) el.textContent = ''; } };
})();
