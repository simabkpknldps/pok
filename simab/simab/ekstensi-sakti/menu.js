// Menu SiMAB di SAKTI: satu tombol di bilah tombol form (di kiri tombol Cetak) yang membuka pop-up berisi
// Mapping Supplier, Mapping COA (impor FA Detail Excel) dan Upload Kuitansi.
(function () {
    const SK = self.__sk, P = self.__skPeta;
    if (!SK || !P) return;
    const { terlihat, bersih } = SK;
    const ID_TOMBOL = 'sk-mn-btn', ID_POPUP = 'sk-mn';
    let sibuk = false;

    // ---------- Tombol di bilah tombol SAKTI ----------
    function pasangTombol() {
        const semua = [...document.querySelectorAll('button')].filter(b => terlihat(b) && !b.closest('.ui-dialog') && b.id !== ID_TOMBOL);
        const cetak = semua.find(b => /^\s*Cetak\s*$/i.test(b.textContent));
        const hapus = semua.find(b => /^\s*Hapus\s*$/i.test(b.textContent));
        const acuan = cetak || hapus; if (!acuan) return;
        // Cetak adalah tombol-belah (p-splitbutton): sisipkan di luar pembungkusnya, bukan di dalamnya, supaya jarak antartombol mengikuti SAKTI.
        const pembungkus = (b) => b.closest('p-splitbutton, .ui-splitbutton') || b;
        let t = document.getElementById(ID_TOMBOL);
        if (t && t.isConnected) {
            if (cetak) { const w = pembungkus(cetak); if (t.nextElementSibling !== w && t.parentNode === w.parentNode) w.parentNode.insertBefore(t, w); }
            return;
        }
        const keluar = semua.find(b => /^\s*Keluar\s*$/i.test(b.textContent));
        t = (keluar || acuan).cloneNode(true); t.id = ID_TOMBOL; t.type = 'button'; t.removeAttribute('disabled');
        t.classList.remove('ui-state-disabled'); t.removeAttribute('ng-reflect-disabled'); t.title = 'Menu SiMAB: mapping supplier, mapping COA, upload kuitansi';
        const ikon = t.querySelector('[class*="fa-"], .ui-button-icon-left');
        if (ikon) ikon.className = 'ui-button-icon-left ui-clickable fa fa-fw fa-th-large';
        const label = t.querySelector('.ui-button-text');
        if (label) label.textContent = 'SiMAB'; else { t.textContent = ''; const s = document.createElement('span'); s.textContent = 'SiMAB'; t.appendChild(s); }
        t.onclick = (e) => { e.preventDefault(); e.stopPropagation(); buka(); };
        if (cetak) { const w = pembungkus(cetak); w.parentNode.insertBefore(t, w); } else { const w = pembungkus(hapus); w.parentNode.insertBefore(t, w.nextSibling); }
        // Samakan jarak dengan jarak Cetak-Keluar yang ada di halaman.
        requestAnimationFrame(() => {
            try {
                const kb = (keluar || hapus), w = pembungkus(cetak || hapus);
                if (!kb || !w || !t.isConnected) return;
                const sisi = (a, b) => b.getBoundingClientRect().left - a.getBoundingClientRect().right;
                const mauJarak = cetak && keluar ? sisi(w, pembungkus(keluar)) : sisi(pembungkus(hapus), pembungkus(semua.find(x => x !== hapus && x.getBoundingClientRect().left > hapus.getBoundingClientRect().right) || hapus));
                const sekarang = sisi(t, w) ;
                if (cetak && isFinite(mauJarak) && isFinite(sekarang)) t.style.marginRight = Math.max(0, (parseFloat(getComputedStyle(t).marginRight) || 0) + (mauJarak - sekarang)) + 'px';
            } catch (e) { }
        });
    }
    let tunda = null;
    new MutationObserver(() => { clearTimeout(tunda); tunda = setTimeout(pasangTombol, 400); }).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(pasangTombol, 3000); pasangTombol();

    // ---------- Pop-up ----------
    const el = (tag, css, teks) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (teks != null) e.textContent = teks; return e; };
    const btn = (teks, warna, fn) => { const b = el('button', 'padding:7px 14px;color:#fff;border:0;border-radius:8px;cursor:pointer;font:12px sans-serif;margin:0 6px 6px 0;background:' + warna, teks); b.type = 'button'; b.onclick = fn; return b; };

    function buka() {
        const lama = document.getElementById(ID_POPUP); if (lama) { lama.remove(); return; }
        let ver = '?'; try { ver = chrome.runtime.getManifest().version; } catch (e) { }
        const lapisan = el('div', 'position:fixed;inset:0;z-index:2147483646;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px'); lapisan.id = ID_POPUP;
        const kotak = el('div', 'background:#fff;color:#0f172a;border-radius:14px;width:min(720px,96vw);max-height:90vh;display:flex;flex-direction:column;font:13px sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.3);overflow:hidden');
        const kepala = el('div', 'display:flex;align-items:center;padding:12px 16px;border-bottom:1px solid #e2e8f0');
        const judul = el('b', 'font-size:15px;flex:1', 'SiMAB untuk SAKTI'); const v = el('span', 'color:#64748b;font-size:11px;margin-right:12px', 'v' + ver);
        const x = el('button', 'border:0;background:none;font-size:20px;cursor:pointer;color:#64748b', '×'); x.type = 'button'; x.onclick = () => { if (!sibuk || confirm('Proses masih berjalan. Tutup pop-up?')) lapisan.remove(); };
        kepala.append(judul, v, x);
        const badan = el('div', 'display:flex;min-height:380px;flex:1;overflow:hidden');
        const menu = el('div', 'width:190px;background:#f1f5f9;padding:10px;flex:none');
        const isi = el('div', 'flex:1;padding:16px;overflow:auto;min-width:0');
        const tabs = [['supplier', 'Mapping Supplier', tampilSupplier], ['coa', 'Mapping COA', tampilCoa], ['kuitansi', 'Upload Kuitansi', tampilKuitansi]];
        const tombolTab = {};
        const pilih = (kode) => {
            tabs.forEach(([k]) => { const b = tombolTab[k]; const aktif = k === kode; b.style.background = aktif ? '#0071e3' : 'transparent'; b.style.color = aktif ? '#fff' : '#0f172a'; });
            isi.textContent = ''; tabs.find(t => t[0] === kode)[2](isi);
        };
        tabs.forEach(([k, nama]) => { const b = el('button', 'display:block;width:100%;text-align:left;padding:9px 12px;border:0;border-radius:8px;cursor:pointer;font:13px sans-serif;margin-bottom:4px', nama); b.type = 'button'; b.onclick = () => pilih(k); tombolTab[k] = b; menu.appendChild(b); });
        badan.append(menu, isi); kotak.append(kepala, badan); lapisan.appendChild(kotak);
        document.body.appendChild(lapisan); pilih('supplier');
    }

    function blokLog() {
        const lg = el('pre', 'height:200px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;margin:8px 0;white-space:pre-wrap;font:11px monospace'); lg.id = 'sk-pt-log'; lg.textContent = P.ambilLog();
        return lg;
    }
    function salinLog() { const s = btn('Salin log', '#64748b', () => { const t = document.createElement('textarea'); t.value = P.ambilLog(); document.body.appendChild(t); t.select(); try { document.execCommand('copy'); s.textContent = 'Tersalin'; } catch (e) { } t.remove(); }); return s; }
    async function jalan(tombol, fn, selesai) {
        if (sibuk) return; sibuk = true; tombol.disabled = true; P.mulai();
        try { const r = await fn(); P.catat('\n■ Selesai: ' + r); } catch (e) { P.catat('\n■ BERHENTI: ' + e.message); }
        sibuk = false; tombol.disabled = false; if (selesai) selesai();
    }

    function tampilSupplier(root) {
        root.append(el('b', 'font-size:14px', 'Mapping Supplier'));
        root.append(el('p', 'color:#475569;margin:6px 0 10px', 'Membaca semua supplier/rekanan dari Referensi Wajib Pajak SAKTI dan menyimpannya di ekstensi ini (hanya di komputer ini). Tidak ada yang diubah di SAKTI.'));
        const st = el('div', 'font-size:12px;color:#334155;margin-bottom:8px');
        const segar = async () => { const r = await P.ringkasData(); st.textContent = 'Tersimpan: ' + r.supplier; }; segar();
        const b = btn('Petakan supplier', '#16a34a', () => jalan(b, P.petakanSupplier, segar));
        const lg = blokLog();
        root.append(st, b, salinLog(), lg);
    }

    function tampilCoa(root) {
        root.append(el('b', 'font-size:14px', 'Mapping COA'));
        root.append(el('p', 'color:#475569;margin:6px 0 10px', 'Impor file Excel "Laporan Ketersediaan Dana Detail" (FA Detail, 16 segmen) dari SAKTI/OMSPAN. Isinya dibaca di komputer ini lalu disimpan di ekstensi, per tahun anggaran, lengkap dengan kode satker di depannya sehingga COA antar-kantor tidak tertukar.'));
        const st = el('div', 'font-size:12px;color:#334155;margin-bottom:8px');
        const segar = async () => { const r = await P.ringkasData(); st.textContent = 'FA Detail tersimpan: ' + r.fa + ' | Peta layar: ' + r.coa; }; segar();
        const file = document.createElement('input'); file.type = 'file'; file.accept = '.xlsx,.xls'; file.style.display = 'none';
        const bImpor = btn('Pilih file FA Detail (.xlsx)', '#0071e3', () => file.click());
        const hasil = el('div', 'margin-top:8px;font-size:12px;color:#0f172a;line-height:1.5');
        file.onchange = async () => {
            const f = file.files && file.files[0]; if (!f) return;
            if (sibuk) return; sibuk = true; bImpor.disabled = true; hasil.style.color = '#334155'; hasil.textContent = 'Membaca ' + f.name + '…';
            try {
                const r = await P.imporFaDetail(f);
                hasil.style.color = '#15803d';
                hasil.textContent = '✓ Tersimpan: TA ' + r.tahun + ', satker ' + r.satker + ' (' + bersih(r.namaSatker, 60) + '): ' + r.item.length + ' item, ' + r.jumlahAkun + ' akun, ' + r.jumlahKro + ' kombinasi kegiatan/KRO' + (r.duplikat ? ' (' + r.duplikat + ' baris kembar diabaikan)' : '') + '.';
            } catch (e) { hasil.style.color = '#b91c1c'; hasil.textContent = '✗ ' + e.message; }
            sibuk = false; bImpor.disabled = false; file.value = ''; segar();
        };
        root.append(st, bImpor, file, hasil);
        const garis = el('div', 'border-top:1px solid #e2e8f0;margin:14px 0 8px');
        const kecil = el('details', 'font-size:12px;color:#475569');
        kecil.append(el('summary', 'cursor:pointer', 'Cadangan: petakan lewat layar SAKTI (beta, lebih lambat)'));
        const tahun = document.createElement('input'); tahun.type = 'number'; tahun.value = P.tahunTerdeteksi(); tahun.style.cssText = 'width:80px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:6px;margin:8px 8px 8px 0';
        const bL = btn('Petakan COA lewat layar', '#64748b', () => jalan(bL, () => P.petakanCoa(Number(tahun.value) || P.tahunTerdeteksi()), segar));
        kecil.append(el('div', 'margin-top:6px', 'Membuka form Rekam sementara (tidak disimpan) dan membaca daftar COA. Tahun anggaran:'), tahun, bL, blokLog(), salinLog());
        root.append(garis, kecil);
    }

    function tampilKuitansi(root) {
        const K = self.__skKuitansi, A = self.__skAnalisis;
        root.append(el('b', 'font-size:14px', 'Upload Kuitansi'));
        root.append(el('p', 'color:#475569;margin:6px 0 10px', 'Pilih satu atau beberapa berkas (PDF atau foto); digabung jadi satu PDF di komputer ini. Jarwo bisa membaca isinya untuk mengisi supplier, COA, uraian, jumlah, dan tanggal. Tanpa Jarwo pun berkas tetap bisa dipasang ke SAKTI.'));
        if (!K) { root.append(el('p', 'color:#b91c1c', 'Modul kuitansi tidak termuat. Perbarui ekstensi lalu F5 tab SAKTI.')); return; }
        const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*'; input.style.display = 'none';
        let berkas = [], hasil = null, bacaan = null, pilihCoa = null, supNpwp = '', dasarUraian = '', uraianOto = '', tahunCoa = new Date().getFullYear();
        const daftar = el('div', 'margin:8px 0;font-size:12px;color:#0f172a');
        const nama = document.createElement('input'); nama.type = 'text'; nama.placeholder = 'Nama berkas PDF (tanpa .pdf)'; nama.value = 'Kuitansi'; nama.style.cssText = 'width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;margin:4px 0 8px';
        const status = el('div', 'font-size:12px;line-height:1.5;margin-top:8px;color:#334155');
        const panelBaca = el('div', 'margin-top:10px');
        const cbDrive = document.createElement('input'); cbDrive.type = 'checkbox';
        const gd = el('div', 'margin:8px 0;font-size:12px;color:#334155');
        const gdBaris = el('label', 'display:flex;gap:6px;align-items:center'); gdBaris.append(cbDrive, el('span', '', 'Simpan juga ke Google Drive saya (opsional)'));
        const gdIsi = el('div', 'margin:6px 0 0 20px;display:none');
        const cid = document.createElement('input'); cid.type = 'text'; cid.placeholder = 'Client ID Google (….apps.googleusercontent.com)'; cid.style.cssText = 'width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font:12px sans-serif';
        const gdInfo = el('div', 'margin-top:4px;color:#64748b;word-break:break-all'), gdStatus = el('div', 'margin-top:4px');
        const bHub = btn('Hubungkan Google Drive', '#0071e3', async () => {
            const r = await new Promise((ok) => { try { chrome.runtime.sendMessage({ type: 'drive-login', clientId: cid.value }, (x) => ok(x || { error: 'Ekstensi tidak menjawab.' })); } catch (e) { ok({ error: e.message }); } });
            gdStatus.style.color = r.error ? '#b91c1c' : '#15803d'; gdStatus.textContent = r.error ? '✗ ' + r.error : '✓ Terhubung ke Google Drive.';
        });
        gdIsi.append(cid, gdInfo, bHub, gdStatus); gd.append(gdBaris, gdIsi);
        const segarDrive = () => { gdIsi.style.display = cbDrive.checked ? 'block' : 'none'; try { chrome.storage.local.set({ driveAktif: cbDrive.checked }); } catch (e) { } };
        cbDrive.onchange = segarDrive;
        try { chrome.runtime.sendMessage({ type: 'drive-info' }, (x) => { if (!x) return; cid.value = x.clientId || ''; gdInfo.textContent = 'Tambahkan alamat ini sebagai "Authorized redirect URI" pada OAuth client (tipe Web application): ' + x.redirect; if (x.terhubung) { gdStatus.style.color = '#15803d'; gdStatus.textContent = '✓ Terhubung.'; } }); chrome.storage.local.get(['driveAktif'], (v) => { if (v && v.driveAktif) { cbDrive.checked = true; segarDrive(); } }); } catch (e) { }
        const lapor = (t, warna) => { status.style.color = warna || '#334155'; status.textContent = t; };
        const gambar = () => {
            daftar.textContent = '';
            if (!berkas.length) { daftar.textContent = 'Belum ada berkas dipilih.'; return; }
            berkas.forEach((f, i) => {
                const baris = el('div', 'display:flex;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid #f1f5f9');
                baris.append(el('span', 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', (i + 1) + '. ' + f.name + ' (' + (f.size / 1024).toFixed(0) + ' KB)'));
                const naik = el('button', 'border:0;background:#e2e8f0;border-radius:6px;cursor:pointer;padding:2px 7px', '↑'); naik.type = 'button'; naik.disabled = i === 0; naik.onclick = () => { [berkas[i - 1], berkas[i]] = [berkas[i], berkas[i - 1]]; hasil = null; gambar(); };
                const hps = el('button', 'border:0;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;padding:2px 7px', '×'); hps.type = 'button'; hps.onclick = () => { berkas.splice(i, 1); hasil = null; gambar(); };
                baris.append(naik, hps); daftar.appendChild(baris);
            });
        };
        input.onchange = () => { berkas = berkas.concat([...input.files]); input.value = ''; hasil = null; if (berkas.length && nama.value === 'Kuitansi') nama.value = berkas[0].name.replace(/\.[^.]+$/, ''); gambar(); if (berkas.length) jalankanBaca(); };
        const siapkan = async () => { if (!hasil) { lapor('Menggabungkan ' + berkas.length + ' berkas…'); hasil = await K.gabung(berkas, nama.value); } return hasil; };

        // ---- hasil analisis (bisa diedit) ----
        const f = {};
        const medan = (label, kunci, tipe) => { const w = el('label', 'display:block;font-size:12px;color:#475569;margin:6px 0 0', label); const i = tipe === 'area' ? document.createElement('textarea') : document.createElement('input'); if (tipe !== 'area') i.type = tipe || 'text'; i.style.cssText = 'display:block;width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font:13px sans-serif;margin-top:2px' + (tipe === 'area' ? ';height:54px' : ''); f[kunci] = i; w.appendChild(i); return w; };
        async function tampilkanBacaan(h) {
            panelBaca.textContent = '';
            const kartu = el('div', 'border:1px solid #bfdbfe;background:#eff6ff;border-radius:10px;padding:10px');
            kartu.append(el('b', 'font-size:13px', 'Hasil bacaan Jarwo (periksa dan ubah bila perlu)'));
            kartu.append(medan('Penyedia / supplier', 'penyedia'), medan('NPWP (bila tertulis)', 'npwp'), medan('Tanggal SPBy / kuitansi', 'tanggal', 'date'), medan('Jumlah (Rp)', 'total', 'number'), medan('Uraian', 'uraian', 'area'));
            f.penyedia.value = h.penyedia || ''; f.npwp.value = h.npwp || ''; f.tanggal.value = h.tanggal || ''; f.total.value = h.total || ''; f.uraian.value = h.uraian || '';
            const sup = el('div', 'margin-top:6px;font-size:12px'); const coa = el('div', 'margin-top:8px;font-size:12px');
            const segarSup = async () => {
                sup.textContent = ''; const m = await A.cocokSupplier({ penyedia: f.penyedia.value, npwp: f.npwp.value });
                if (!m.ada) { sup.append(el('span', 'color:#92400e', 'Daftar supplier belum dipetakan (menu Mapping Supplier).')); return; }
                if (!m.daftar.length) { sup.append(el('span', 'color:#92400e', 'Tidak ada supplier yang mirip di daftar SAKTI Anda; perlu didaftarkan dulu.')); return; }
                sup.append(el('div', 'color:#475569', 'Supplier mirip di SAKTI (klik untuk memakai):'));
                m.daftar.forEach(x => { const c = el('button', 'display:block;width:100%;text-align:left;border:1px solid #cbd5e1;background:#fff;border-radius:6px;padding:4px 8px;margin-top:3px;cursor:pointer;font:12px sans-serif', x.nama + (x.npwp ? ' · ' + x.npwp : '') + (x.skor >= 2 ? '  ✓ NPWP sama' : '')); c.type = 'button'; c.onclick = () => { f.penyedia.value = x.nama; if (x.npwp) f.npwp.value = x.npwp; supNpwp = x.skor >= 2 ? (x.npwp || '') : ''; }; sup.append(c); });
                if (m.daftar[0].skor >= 2) { f.penyedia.value = m.daftar[0].nama; supNpwp = m.daftar[0].npwp || ''; } else supNpwp = '';
            };
            dasarUraian = h.uraian || ''; uraianOto = '';
            const terapkanUraian = () => { if (!pilihCoa) return; const u = f.uraian.value.trim(); if (!u || u === uraianOto || u === dasarUraian) { uraianOto = A.susunUraian(pilihCoa, dasarUraian); f.uraian.value = uraianOto; } };
            const tampilCoa = (m, wadah) => { tahunCoa = m.tahun || tahunCoa;
                wadah.textContent = '';
                m.daftar.forEach((x, i) => { const w = el('label', 'display:flex;gap:6px;align-items:flex-start;border:1px solid #cbd5e1;background:#fff;border-radius:6px;padding:5px 8px;margin-top:3px;cursor:pointer'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'sk-coa'; r.onchange = () => { pilihCoa = x.it; terapkanUraian(); }; if (pilihCoa && pilihCoa === x.it) r.checked = true; else if (!pilihCoa && i === 0) { r.checked = true; pilihCoa = x.it; }
                    w.append(r, el('span', '', x.it.kegiatan + '.' + x.it.kro + ' · ' + x.it.akun + ' ' + x.it.akunNama + ' · ' + x.it.item + ' ' + x.it.uraian + ' (sisa Rp ' + Number(x.it.sisa).toLocaleString('id-ID') + ')')); wadah.append(w); });
            };
            const hasilCoa = el('div', ''), hasilCari = el('div', '');
            const segarCoa = async () => {
                coa.textContent = ''; pilihCoa = null; hasilCoa.textContent = '';
                const m = await A.cocokCoa({ uraian: f.uraian.value, rincian: h.rincian, total: Number(f.total.value) || 0, tanggal: f.tanggal.value });
                if (!m.ada) { coa.append(el('span', 'color:#92400e', 'FA Detail tahun ' + m.tahun + ' belum diimpor (menu Mapping COA).')); return; }
                coa.append(el('div', 'color:#475569', m.daftar.length ? 'COA yang mirip (TA ' + m.tahun + ', pilih satu):' : 'Tidak ada item COA yang mirip. Cari manual di bawah.'));
                coa.append(hasilCoa); tampilCoa(m, hasilCoa); terapkanUraian();
                const cari = document.createElement('input'); cari.type = 'search'; cari.placeholder = 'Cari COA: kode akun, kegiatan, atau uraian…'; cari.style.cssText = 'display:block;width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font:13px sans-serif;margin-top:8px';
                let tmr = null; cari.oninput = () => { clearTimeout(tmr); tmr = setTimeout(async () => { const q = await A.cariCoa(cari.value); hasilCari.textContent = ''; if (!cari.value.trim()) return; if (!q.daftar.length) { hasilCari.append(el('div', 'color:#92400e;margin-top:4px', 'Tidak ditemukan.')); return; } pilihCoa = null; hasilCoa.textContent = ''; tampilCoa(q, hasilCari); terapkanUraian(); }, 250); };
                coa.append(cari, hasilCari);
            };
            const bCocok = el('button', 'margin-top:8px;border:0;background:#0071e3;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;font:12px sans-serif', 'Cocokkan ulang supplier & COA'); bCocok.type = 'button'; bCocok.onclick = () => { segarSup(); segarCoa(); };
            const sel = (opsi) => { const e = document.createElement('select'); e.style.cssText = 'padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font:12px sans-serif;margin-right:6px'; opsi.forEach(o => { const p = document.createElement('option'); p.value = p.textContent = o; e.appendChild(p); }); return e; };
            f.sd = sel(['RM', 'PNBP']); f.jenis = sel(['UP', 'TUP']);
            const baris2 = el('div', 'margin-top:8px;font-size:12px;color:#475569', 'Sumber dana: '); baris2.append(f.sd, el('span', '', 'Jenis: '), f.jenis);
            kartu.append(sup, coa, bCocok, baris2);
            const rincian = (h.rincian || []).filter(x => x.nama).map(x => x.nama + ' (' + Number(x.jumlah).toLocaleString('id-ID') + ')').join('; ');
            if (rincian) kartu.append(el('div', 'margin-top:8px;font-size:11px;color:#64748b', 'Rincian terbaca: ' + rincian));
            kartu.append(el('div', 'margin-top:4px;font-size:11px;color:#64748b', 'Keyakinan Jarwo: ' + Math.round((h.keyakinan || 0) * 100) + '%. Selalu periksa sebelum disimpan.'));
            panelBaca.append(kartu); await segarSup(); await segarCoa();
        }
        const ambilDraf = () => ({ penyedia: f.penyedia && f.penyedia.value, npwp: f.npwp && f.npwp.value, tanggal: f.tanggal && f.tanggal.value, total: Number(f.total && f.total.value) || 0, uraian: f.uraian && f.uraian.value, coa: pilihCoa });

        const bPilih = btn('Pilih berkas…', '#0071e3', () => input.click());
        const jalankanBaca = async () => {
            if (sibuk) return; sibuk = true; bBaca.disabled = true;
            const kosong = { penyedia: '', npwp: '', tanggal: '', total: 0, uraian: '', rincian: [], keyakinan: 0 };
            try {
                if (!A) throw new Error('Modul analisis tidak termuat. Perbarui ekstensi lalu F5 tab SAKTI.');
                const h = await siapkan(); lapor('Jarwo membaca ' + h.file.name + '…');
                const r = await A.analisis(h.file); bacaan = r.hasil;
                lapor('✓ Jarwo selesai membaca. Sisa jatah analisis tanpa login: ' + r.sisa + ' dokumen (per 5 jam).', '#15803d'); await tampilkanBacaan(bacaan);
            } catch (e) { lapor('✗ ' + e.message + ' Silakan isi manual di bawah.', '#b91c1c'); bacaan = kosong; await tampilkanBacaan(bacaan); }
            sibuk = false; bBaca.disabled = false;
        };
        const bBaca = btn('Analisis ulang dengan Jarwo', '#7c3aed', jalankanBaca);
        const bManual = btn('Isi manual', '#64748b', async () => { bacaan = { penyedia: '', npwp: '', tanggal: '', total: 0, uraian: '', rincian: [], keyakinan: 0 }; await tampilkanBacaan(bacaan); });
        const bPasang = btn('Gabung & pasang ke SAKTI', '#16a34a', async () => {
            if (sibuk) return; sibuk = true; bPasang.disabled = true;
            try {
                const h = await siapkan();
                const sebelum = [...document.querySelectorAll('.ui-dialog')].filter(SK.terlihat);
                const pesan = await K.pasangKeSakti(h.file);
                const draf = ambilDraf(); try { await chrome.storage.local.set({ draftKuitansi: Object.assign({}, draf, { berkas: h.file.name, waktu: new Date().toISOString() }) }); } catch (e) { }
                lapor('✓ ' + h.file.name + ': ' + h.halaman + ' halaman, ' + h.mb.toFixed(2) + ' MB. ' + pesan + '. Menunggu popup SAKTI…', '#15803d');
                const pop = await K.tungguPopupBaru(sebelum, 15000);
                if (pop) {
                    let struktur = ''; try { struktur = JSON.stringify(SK.pindai(), null, 1); } catch (e) { struktur = 'gagal memindai: ' + e.message; }
                    lapor('✓ Popup SAKTI muncul: "' + SK.bersih(pop.textContent, 120) + '". Pengisian otomatis popup ini dibuat di tahap berikutnya; sementara isi manual dengan data di atas. Tombol di bawah menyalin struktur popup untuk saya.', '#15803d');
                    const bs = btn('Salin struktur popup', '#0071e3', () => { const t = document.createElement('textarea'); t.value = struktur; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); bs.textContent = 'Tersalin'; } catch (e) { } t.remove(); });
                    status.append(el('div', 'margin-top:6px'), bs);
                } else lapor('✓ ' + h.file.name + ' terpasang. Popup SAKTI belum terlihat dalam 15 detik; lanjutkan manual di SAKTI.', '#15803d');
            } catch (e) { lapor('✗ ' + e.message, '#b91c1c'); }
            sibuk = false; bPasang.disabled = false;
        });
        const bSimpan = btn('Simpan ke SAKTI', '#dc2626', async () => {
            if (sibuk) return;
            const d = ambilDraf(), R = self.__skRunner;
            const salah = !R ? 'Modul pengisi SAKTI tidak termuat.' : !bacaan ? 'Analisis atau isi manual dulu.' : !d.penyedia ? 'Supplier belum diisi.' : !d.coa ? 'COA belum dipilih.' : !(d.total > 0) ? 'Jumlah belum diisi.' : !d.uraian ? 'Uraian belum diisi.' : !d.tanggal ? 'Tanggal belum diisi.' : d.total > Number(d.coa.sisa) ? 'Jumlah Rp ' + d.total.toLocaleString('id-ID') + ' melebihi sisa pagu item (Rp ' + Number(d.coa.sisa).toLocaleString('id-ID') + ').' : '';
            if (salah) { lapor('✗ ' + salah, '#b91c1c'); return; }
            sibuk = true; bSimpan.disabled = true; let akhir = null;
            try {
                const h = await siapkan();
                const job = await A.buatJob(d, { tahun: tahunCoa, sd: f.sd.value, jenis: f.jenis.value, npwp: supNpwp });
                job.__sebelumSimpan = async () => K.pasangKeSakti(h.file);
                lapor('Mengisi form SAKTI… jangan klik apa pun di halaman sampai selesai.');
                await R.proses(job, 'lokal', (o) => { akhir = o; if (o.status === 'jalan' && o.pesan) lapor(o.pesan); });
                if (!akhir || akhir.status !== 'sukses') {
                    const baris = akhir && akhir.status === 'butuh-wp' ? 'Supplier "' + (akhir.nama || d.penyedia) + '" belum terdaftar di SAKTI. Daftarkan dulu di Referensi Wajib Pajak.' : (akhir && akhir.pesan) || 'Proses berhenti tanpa keterangan.';
                    lapor('✗ ' + baris + (akhir && akhir.status === 'ragu' ? ' (hasil belum pasti; periksa SAKTI sebelum mengulang agar tidak ganda)' : ''), '#b91c1c');
                    if (akhir && akhir.log) { const bl = btn('Salin log', '#64748b', () => { const t = document.createElement('textarea'); t.value = akhir.log; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); bl.textContent = 'Tersalin'; } catch (e) { } t.remove(); }); status.append(el('div', 'margin-top:6px'), bl); }
                } else {
                    let pesan = '✓ Tersimpan di SAKTI' + (akhir.spby ? ' (SPBy-' + akhir.spby + ')' : '') + (akhir.nomor ? ', No. ' + akhir.nomor : '') + '.';
                    if (job.__dokGagal) pesan += ' Dokumen belum terpasang di SAKTI (' + job.__dokGagal + '); unggah manual.';
                    lapor(pesan, '#15803d');
                    try { const s0 = await chrome.storage.local.get(['riwayatKuitansi']); const rw = s0.riwayatKuitansi || []; rw.unshift({ waktu: new Date().toISOString(), spby: akhir.spby || '', nomor: akhir.nomor || '', penyedia: d.penyedia, total: d.total, uraian: d.uraian, akun: d.coa.akun, item: d.coa.item, berkas: h.file.name }); await chrome.storage.local.set({ riwayatKuitansi: rw.slice(0, 500) }); } catch (e) { }
                    if (cbDrive.checked) {
                        status.append(el('div', 'margin-top:4px', 'Mengunggah ke Google Drive…'));
                        const bersihNama = (t) => String(t || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
                        const nm = (d.tanggal || '') + ' ' + bersihNama(d.penyedia) + (akhir.spby ? ' SPBy-' + akhir.spby : '') + '.pdf';
                        const b64 = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(h.file); });
                        const r = await new Promise((ok) => { try { chrome.runtime.sendMessage({ type: 'drive-upload', nama: nm, folder: ['SiMAB Kuitansi', String((d.tanggal || '').slice(0, 4) || new Date().getFullYear())], berkas: b64 }, (x) => ok(x || { error: 'Ekstensi tidak menjawab.' })); } catch (e) { ok({ error: e.message }); } });
                        if (r.error) status.append(el('div', 'margin-top:4px;color:#b91c1c', '✗ Drive: ' + r.error));
                        else { const a = el('a', 'color:#0071e3', 'Buka di Drive'); a.href = r.link; a.target = '_blank'; a.rel = 'noopener'; status.append(el('div', 'margin-top:4px;color:#15803d', '✓ Tersimpan di Google Drive: ' + nm + ' · '), a); }
                    }
                }
            } catch (e) { lapor('✗ ' + e.message, '#b91c1c'); }
            sibuk = false; bSimpan.disabled = false;
        });
        const bUnduh = btn('Unduh PDF gabungan', '#94a3b8', async () => {
            try { const h = await siapkan(); const u = URL.createObjectURL(h.file), a = document.createElement('a'); a.href = u; a.download = h.file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); lapor('✓ ' + h.file.name + ': ' + h.halaman + ' halaman, ' + h.mb.toFixed(2) + ' MB diunduh.', '#15803d'); }
            catch (e) { lapor('✗ ' + e.message, '#b91c1c'); }
        });
        gambar();
        root.append(bPilih, input, daftar, nama, bBaca, bManual, panelBaca, gd, bSimpan, bPasang, bUnduh, status);
    }
})();
