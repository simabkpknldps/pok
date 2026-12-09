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
        lapisan.addEventListener('mousedown', (e) => { if (e.target === lapisan && !sibuk) lapisan.remove(); });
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
        const K = self.__skKuitansi;
        root.append(el('b', 'font-size:14px', 'Upload Kuitansi'));
        root.append(el('p', 'color:#475569;margin:6px 0 10px', 'Pilih satu atau beberapa berkas (PDF atau foto). Semuanya digabung jadi satu PDF di komputer ini, lalu dipasang ke kolom unggah dokumen SAKTI. Buka dulu dialog/halaman unggah dokumen di SAKTI sebelum menekan "Pasang ke SAKTI".'));
        if (!K) { root.append(el('p', 'color:#b91c1c', 'Modul kuitansi tidak termuat. Perbarui ekstensi lalu F5 tab SAKTI.')); return; }
        const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*'; input.style.display = 'none';
        let berkas = [], hasil = null;
        const daftar = el('div', 'margin:8px 0;font-size:12px;color:#0f172a');
        const nama = document.createElement('input'); nama.type = 'text'; nama.placeholder = 'Nama berkas PDF (tanpa .pdf)'; nama.value = 'Kuitansi'; nama.style.cssText = 'width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;margin:4px 0 8px';
        const status = el('div', 'font-size:12px;line-height:1.5;margin-top:8px;color:#334155');
        const gd = el('label', 'display:flex;gap:6px;align-items:center;margin:8px 0;font-size:12px;color:#94a3b8'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.disabled = true; gd.append(cb, el('span', '', 'Simpan juga ke Google Drive saya (opsional, perlu login Google; segera hadir)'));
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
        input.onchange = () => { berkas = berkas.concat([...input.files]); input.value = ''; hasil = null; if (berkas.length && nama.value === 'Kuitansi') nama.value = berkas[0].name.replace(/\.[^.]+$/, ''); gambar(); };
        const siapkan = async () => { if (!hasil) { status.style.color = '#334155'; status.textContent = 'Menggabungkan ' + berkas.length + ' berkas…'; hasil = await K.gabung(berkas, nama.value); } return hasil; };
        const bPilih = btn('Pilih berkas…', '#0071e3', () => input.click());
        const bPasang = btn('Gabung & pasang ke SAKTI', '#16a34a', async () => {
            if (sibuk) return; sibuk = true; bPasang.disabled = true;
            try {
                const h = await siapkan();
                status.style.color = '#15803d'; status.textContent = '✓ ' + h.file.name + ': ' + h.halaman + ' halaman, ' + h.mb.toFixed(2) + ' MB' + (h.besar ? ' (cukup besar; bila SAKTI menolak, kecilkan foto)' : '') + '. ' + K.pasangKeSakti(h.file) + '. Lanjutkan dengan menekan tombol unggah/simpan di SAKTI.';
            } catch (e) { status.style.color = '#b91c1c'; status.textContent = '✗ ' + e.message; }
            sibuk = false; bPasang.disabled = false;
        });
        const bUnduh = btn('Unduh PDF gabungan', '#64748b', async () => {
            try { const h = await siapkan(); const u = URL.createObjectURL(h.file), a = document.createElement('a'); a.href = u; a.download = h.file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); status.style.color = '#15803d'; status.textContent = '✓ ' + h.file.name + ': ' + h.halaman + ' halaman, ' + h.mb.toFixed(2) + ' MB diunduh.'; }
            catch (e) { status.style.color = '#b91c1c'; status.textContent = '✗ ' + e.message; }
        });
        gambar();
        root.append(bPilih, input, daftar, nama, gd, bPasang, bUnduh, status);
    }
})();
