/**
 * tte.js - jalan di satu.kemenkeu.go.id (Nadine > TTE Eksternal).
 * Mengerjakan, atas perintah SiMAB, langkah yang selama ini manual:
 *   unggah DNP (nama "DNP <nomor ST>") -> simpan -> ikon mata -> TTE File (PIN) -> tab Arsip -> ikon mata
 *   -> Tambah Penandatangan (pegawai internal, nama PPK) -> centang, simpan -> Download.
 * PIN hanya ada di memori selama proses; tidak disimpan dan tidak dicatat di log.
 * Halaman dicari lewat teks tombol (bukan kelas CSS) supaya tahan perubahan tampilan; tiap kegagalan
 * menyertakan ringkasan isi layar agar bisa diperbaiki.
 */
(function () {
    if (window.__simabTte) return; window.__simabTte = true;
    const tunggu = (ms) => new Promise(r => setTimeout(r, ms));
    const bersih = (t, n) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, n || 200);
    const terlihat = (el) => { if (!el || !el.getBoundingClientRect) return false; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
    async function sampai(fn, ms, langkah) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { let v = null; try { v = fn(); } catch (e) { } if (v) return v; await tunggu(langkah || 150); } return null; }
    let log = [];
    const catat = (t) => { log.push(String(t)); const el = document.getElementById('sk-tte-log'); if (el) { el.textContent = log.join('\n'); el.scrollTop = el.scrollHeight; } };

    function klik(el) {
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { }
        const o = { bubbles: true, cancelable: true, view: window };
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(t => { try { el.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); } catch (e) { } });
        try { el.click(); } catch (e) { el.dispatchEvent(new MouseEvent('click', o)); }
    }
    function setNilai(el, v) {
        el.focus();
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
        ['input', 'change'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
    }
    async function ketik(el, teks) {          // per karakter: kolom pencarian/autocomplete biasanya menunggu input bertahap
        el.focus();
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true }));
        let s = '';
        for (const ch of String(teks)) {
            el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
            s += ch; set.call(el, s);
            el.dispatchEvent(new InputEvent('input', { data: ch, inputType: 'insertText', bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
            await tunggu(25);
        }
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function enter(el) {          // pencarian pegawai baru jalan setelah Enter
        const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        el.focus(); ['keydown', 'keypress', 'keyup'].forEach(t => el.dispatchEvent(new KeyboardEvent(t, o)));
    }

    // ---- pencarian elemen lewat teks ----
    const KLIKABEL = 'button, a, [role=button], [role=tab], [role=menuitem], [role=option], [role=radio], [role=checkbox], input[type=button], input[type=submit], label, li, .btn, .tab, .nav-link';
    const teksEl = (el) => bersih(el.value && /^(button|submit)$/.test(el.type || '') ? el.value : el.textContent, 120);
    function dialogAtas() {
        const vis = (sel) => [...document.querySelectorAll(sel)].filter(terlihat).filter(d => d.querySelector('input, textarea, button, select, a'));
        const luar = (arr) => arr.filter(d => !arr.some(x => x !== d && x.contains(d)));      // pembungkus terluar (bukan footer/header di dalamnya)
        const penuh = (d) => { const r = d.getBoundingClientRect(); return r.width >= innerWidth * 0.98 && r.height >= innerHeight * 0.98; };      // latar gelap
        let arr = vis('[role=dialog], [aria-modal=true]');
        if (arr.length) { const l = luar(arr); const kecil = l.filter(d => !penuh(d)); return (kecil.length ? kecil : l).pop(); }
        arr = vis('.modal.show, .modal-dialog, .v-dialog, .v-overlay__content, .q-dialog, .mat-dialog-container, .swal2-popup, .ant-modal, .el-dialog, .MuiDialog-paper, .p-dialog, .ui-dialog, .cdk-overlay-pane, [class*=modal], [class*=Modal], [class*=dialog], [class*=Dialog]');
        const l = luar(arr).filter(d => !penuh(d));
        return l.length ? l[l.length - 1] : null;
    }
    function cariTeks(re, root, opsi) {
        const r = root || document, o = opsi || {};
        const semua = [...r.querySelectorAll(KLIKABEL)].filter(terlihat).filter(el => re.test(teksEl(el)));
        if (semua.length) return o.semua ? semua : semua.sort((a, b) => teksEl(a).length - teksEl(b).length)[0];
        const leaf = [...r.querySelectorAll('span, div, p, b, strong, td, th, h1, h2, h3, h4, h5, small')].filter(terlihat).filter(el => re.test(bersih(el.textContent, 120)) && ![...el.children].some(c => re.test(bersih(c.textContent, 120))));
        return o.semua ? leaf : (leaf[0] || null);
    }
    async function tekan(re, ms, root, nama) {
        const el = await sampai(() => cariTeks(re, typeof root === 'function' ? root() : root), ms || 6000);
        if (!el) throw new Error('"' + (nama || re) + '" tidak ditemukan.');
        klik(el.closest && el.closest(KLIKABEL) && !el.matches(KLIKABEL) ? el.closest(KLIKABEL) : el);
        return el;
    }
    function ringkas() {      // ringkasan layar untuk diagnosis (tanpa isi isian)
        const d = dialogAtas(), r = d || document;
        const btn = [...r.querySelectorAll('button, a, [role=button], [role=tab], input[type=button], input[type=submit]')].filter(terlihat).map(e => teksEl(e)).filter(Boolean).slice(0, 25);
        const inp = [...r.querySelectorAll('input, textarea, select')].filter(terlihat).map(e => (e.type || e.tagName.toLowerCase()) + (e.placeholder ? '[' + e.placeholder + ']' : '') + (e.getAttribute('aria-label') ? '{' + e.getAttribute('aria-label') + '}' : '')).slice(0, 12);
        return 'url=' + location.pathname + location.search + ' | ' + (d ? 'dialog: ' + bersih(d.textContent, 260) : 'tanpa dialog') + ' | tombol: ' + btn.join(' / ') + ' | isian: ' + inp.join(', ');
    }
    const kataPesan = /\b(gagal|salah|invalid|tidak valid|tidak sesuai|ditolak|error|expired|kedaluwarsa|terkunci|diblokir)\b/i;
    function pesanGalat() {
        const sel = '[role=alert], .toast, .snackbar, .v-snackbar, .swal2-popup, .Toastify, .alert, .alert-danger, .notification, .q-notification, .ant-message, .ant-notification, .el-message, .p-toast, .mat-snack-bar-container, .toast-message, [class*=toast], [class*=Toast], [class*=snack], [class*=error], [class*=invalid]';
        const el = [...document.querySelectorAll(sel)].filter(terlihat).map(e => bersih(e.textContent, 200)).find(t => t && kataPesan.test(t));
        return el || '';
    }

    // ---- baris daftar & ikon aksi ----
    function barisUntuk(teks) {
        const kunci = bersih(teks).toLowerCase();
        const cocok = [...document.querySelectorAll('tr, [role=row], li, .v-data-table__tr, .row, [class*=row], [class*=item]')].filter(terlihat).filter(el => bersih(el.textContent, 400).toLowerCase().includes(kunci));
        const sempit = cocok.filter(el => !cocok.some(x => x !== el && el.contains(x)));
        const baik = sempit.find(el => el.getBoundingClientRect().height <= 170 && el.querySelector('button, a, svg, i, [role=button]'));
        if (baik) return baik;
        // Susunan tanpa tag baris baku: ambil elemen terkecil yang memuat nama, naik sampai baris (tinggi wajar) yang punya ikon aksi.
        const leaf = [...document.querySelectorAll('td, span, div, p, a, b, strong')].filter(terlihat).filter(el => bersih(el.textContent, 400).toLowerCase().includes(kunci) && ![...el.children].some(c => bersih(c.textContent, 400).toLowerCase().includes(kunci)))[0];
        if (!leaf) return sempit[0] || null;
        let hasil = null;
        for (let p = leaf, i = 0; p && i < 8; p = p.parentElement, i++) { if (p.getBoundingClientRect().height > 170) break; if (p.querySelector('button, a, svg, i, [role=button]') && p !== leaf) hasil = p; }
        return hasil || sempit[0] || null;
    }
    const bahaya = /trash|delete|hapus|remove|bin\b|danger|\bdel\b/i;
    function merah(el) { const m = getComputedStyle(el).color.match(/\d+/g); if (!m) return false; const [r, g, b] = m.map(Number); return r > 170 && g < 90 && b < 90; }
    function ikonMata(baris) {
        // Daftar Angular Material: ikon aksi ada di sel kolom "action"; ikon di kolom lain (mis. chip status) bukan sasaran.
        const aksi = baris.querySelector('td[class*=column-action], td[class*=action], td[class*=aksi], [class*=column-action], [class*=cell-action], [class*=aksi]');
        const dasar = aksi || baris, br = baris.getBoundingClientRect();
        let cand = [...dasar.querySelectorAll('button, a, [role=button], mat-icon, svg, i, [class*=icon]')].filter(terlihat).map(e => (e.closest('button, a, [role=button]') || e)).filter((e, i, a) => a.indexOf(e) === i);
        if (!aksi) cand = cand.filter(e => e.getBoundingClientRect().left > br.left + br.width * 0.55);
        cand = cand.filter(e => !bahaya.test(e.outerHTML.slice(0, 500)) && !merah(e) && ![...(e.querySelectorAll ? e.querySelectorAll('*') : [])].some(c => merah(c)));
        const eksplisit = cand.find(e => /eye|view|lihat|detail|visibility|preview/i.test(e.outerHTML.slice(0, 500) + (e.getAttribute('title') || '') + (e.getAttribute('aria-label') || '')));
        catat('  sel aksi: ' + (aksi ? 'ditemukan' : 'tidak ada (memakai posisi)') + ', kandidat ikon: ' + cand.length);
        return eksplisit || cand.sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left)[0] || null;
    }
    const deskEl = (e) => e ? (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + bersih(e.className, 60).replace(/\s+/g, '.') : '') + ' ' + bersih(e.outerHTML, 140)) : '(tidak ada)';
    const pratinjauTerbuka = () => /\/preview\b/.test(location.pathname) || !!cariTeks(/^(TTE File|Download|Ubah File Utama|Tambah Penandatangan)$/i);
    async function bukaDokumen(nama, tab) {
        for (let coba = 1; coba <= 4; coba++) {
            // Daftar sering dimuat ulang tepat setelah simpan/pindah tab: tunggu baris stabil dulu agar klik tidak mengenai elemen lama.
            let baris = await sampai(() => barisUntuk(nama), coba === 1 ? 12000 : 6000);
            if (!baris) throw new Error('Baris "' + nama + '" tidak ada di daftar' + (tab ? ' tab ' + tab : '') + '.');
            const r0 = baris.getBoundingClientRect(); await tunggu(900);
            const b2 = barisUntuk(nama); if (b2) baris = b2;
            const ikon = ikonMata(baris); if (!ikon) throw new Error('Ikon mata pada baris "' + nama + '" tidak ditemukan. ' + ringkas());
            if (coba === 1) catat('  ikon yang diklik: ' + deskEl(ikon));
            const r = ikon.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            if (coba === 1) klik(ikon);
            else if (coba === 2) { const t = document.elementFromPoint(cx, cy); catat('  percobaan 2: klik elemen di titik ikon: ' + deskEl(t)); klik(t || ikon); }
            else if (coba === 3) { const w = ikon.querySelector('svg, mat-icon') || ikon.firstElementChild || ikon.parentElement || ikon; catat('  percobaan 3: klik isi ikon: ' + deskEl(w)); klik(w); }
            else { const sel = (baris.querySelector('td[class*=action]') || baris.querySelector('td:last-child') || baris); const k1 = sel.firstElementChild; catat('  percobaan 4: klik anak pertama sel aksi: ' + deskEl(k1)); klik(k1 || sel); }
            if (await sampai(pratinjauTerbuka, 6000)) { await tunggu(800); return; }
            catat('  halaman dokumen belum terbuka (percobaan ' + coba + ')');
        }
        throw new Error('Halaman dokumen tidak terbuka setelah menekan ikon mata (4 percobaan). ' + ringkas());
    }
    // Tab "File TTE" / "Arsip" di halaman TTE Eksternal. Menu "Arsip" di sidebar Nadine bernama sama, jadi tab dicari
    // sebagai saudara dari "File TTE" (bukan sembarang teks "Arsip").
    function elemenTab(tab) {
        const ft = (cariTeks(/^File TTE$/i, null, { semua: true }) || []).filter(x => !x.closest('nav, aside, [class*=sidebar], [class*=Sidebar]'));
        if (/^File TTE$/i.test(tab)) return ft[0] || null;
        const re = new RegExp('^' + tab + '$', 'i');
        for (const f of ft) {
            for (let p = f.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
                const c = (cariTeks(re, p, { semua: true }) || []).filter(x => x !== f && !f.contains(x));
                if (c.length) return c[0];
            }
        }
        return null;
    }
    async function keDaftar(tab) {          // kembali ke Nadine > TTE Eksternal, lalu pilih tab (File TTE / Arsip)
        if (!/tte-eksternal/.test(location.pathname) || /preview/.test(location.pathname)) {
            const kembali = cariTeks(/^Kembali$/i);
            if (kembali) { klik(kembali); await tunggu(900); }
            if (!/tte-eksternal/.test(location.pathname) || /preview/.test(location.pathname) || !elemenTab('File TTE')) {
                const m = cariTeks(/^TTE Eksternal\b/i, document.querySelector('nav, aside, [class*=sidebar], [class*=Sidebar]') || document);
                if (m) { klik(m.closest(KLIKABEL) || m); await tunggu(1200); }
            }
        }
        const t = await sampai(() => elemenTab(tab), 8000);
        if (!t) throw new Error('Tab "' + tab + '" tidak ditemukan di halaman TTE Eksternal.');
        klik(t); await tunggu(1200);
    }

    // ---- upload ----
    const b64ke = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
    function labelDari(el) {
        const a = [el.getAttribute('aria-label'), el.placeholder, el.name, el.id];
        if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) a.push(l.textContent); }
        let p = el.parentElement; for (let i = 0; i < 3 && p; i++, p = p.parentElement) { const l = p.querySelector('label'); if (l && !l.contains(el)) { a.push(l.textContent); break; } }
        return bersih(a.filter(Boolean).join(' '), 120).toLowerCase();
    }
    // Menunggu pesan dari tte-hook.js (dunia halaman) berdasarkan jenisnya.
    const penunggu = {};
    const tungguHook = (jenis, ms) => new Promise((ok) => { penunggu[jenis] = (m) => { delete penunggu[jenis]; ok(m); }; setTimeout(() => { if (penunggu[jenis]) { delete penunggu[jenis]; ok(null); } }, ms); });
    const aktif = (b) => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !/(^|\s)(disabled|is-disabled|btn-disabled)(\s|$)/i.test(b.className || '');
    async function unggah(job) {
        await tekan(/^\+?\s*Tambah File$/i, 8000, null, 'Tambah File');
        const dlg = await sampai(() => dialogAtas(), 6000);
        if (!dlg) throw new Error('Dialog Tambah File tidak terbuka. ' + ringkas());
        const nama = job.nama + '.pdf';
        let fi = dlg.querySelector('input[type=file]') || document.querySelector('input[type=file]');
        if (fi) {
            const dt = new DataTransfer(); dt.items.add(new File([b64ke(job.pdfBase64)], nama, { type: 'application/pdf' }));
            fi.files = dt.files; fi.dispatchEvent(new Event('input', { bubbles: true })); fi.dispatchEvent(new Event('change', { bubbles: true }));
            catat('  file dimasukkan lewat kolom file yang ada');
        } else {
            // Tombol "Upload Lampiran" membuat/memakai kolom file tersembunyi; jendela pilih-berkas OS dicegah oleh tte-hook.js.
            const pilih = cariTeks(/upload lampiran|pilih file|browse|unggah|upload|telusuri/i, dlg);
            if (!pilih) throw new Error('Tombol "Upload Lampiran" tidak ditemukan. ' + ringkas());
            window.postMessage({ simabTteCmd: 'tangkapFile' }, '*'); await tunggu(250);
            const tangkap = tungguHook('file-input', 6000);
            klik(pilih.closest(KLIKABEL) || pilih);
            const t = await tangkap;
            if (!t) { window.postMessage({ simabTteCmd: 'lepasFile' }, '*'); fi = dlg.querySelector('input[type=file]') || document.querySelector('input[type=file]'); if (!fi) throw new Error('Kolom file tidak tertangkap setelah menekan Upload Lampiran. Tutup jendela pilih-berkas bila terbuka. ' + ringkas()); }
            else {
                const diisi = tungguHook('file-diisi', 6000);
                window.postMessage({ simabTteCmd: 'isiFile', base64: job.pdfBase64, nama }, '*');
                const r = await diisi; window.postMessage({ simabTteCmd: 'lepasFile' }, '*');
                if (!r || !r.ok) throw new Error('Gagal mengisi file ke kolom upload' + (r && r.catatan ? ': ' + r.catatan : '') + '.');
                catat('  file dimasukkan lewat tangkapan kolom file');
            }
        }
        await tunggu(800);
        const isian = [...dlg.querySelectorAll('input:not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')].filter(terlihat);
        if (!isian.length) throw new Error('Kolom Nama File / Deskripsi tidak ada di dialog. ' + ringkas());
        const nm = isian.find(e => /nama/.test(labelDari(e))) || isian[0];
        const ds = isian.find(e => e !== nm && /deskripsi|uraian|keterangan|description/.test(labelDari(e))) || isian.find(e => e !== nm);
        setNilai(nm, job.nama); if (ds) setNilai(ds, job.deskripsi || job.nama);
        await tunggu(500);
        if (bersih(nm.value) !== bersih(job.nama)) throw new Error('Kolom nama tidak menerima nilai (berisi: ' + nm.value + ').');
        const simpan = await sampai(() => { const b = cariTeks(/^Simpan$/i, dlg); return aktif(b) ? b : null; }, 6000);
        if (!simpan) throw new Error('Tombol Simpan tetap nonaktif (isian wajib / lampiran belum diterima). ' + ringkas());
        klik(simpan);
        const tutup = await sampai(() => !document.contains(dlg) || !terlihat(dlg), 15000);
        const g = pesanGalat(); if (g) throw new Error('Penyimpanan ditolak: ' + g);
        if (!tutup) throw new Error('Dialog Tambah File masih terbuka setelah Simpan. ' + ringkas());
        await tunggu(1500);
    }

    // ---- TTE ----
    async function tteFile(job) {
        await tekan(/^TTE File$/i, 8000, null, 'TTE File');
        const dlg = await sampai(() => { const d = dialogAtas(); return d && d.querySelector('input') ? d : null; }, 8000);
        const pin = (dlg && [...dlg.querySelectorAll('input')].filter(terlihat).find(e => e.type === 'password' || /pin|passphrase|sandi|otp/.test(labelDari(e)))) || [...document.querySelectorAll('input[type=password]')].filter(terlihat)[0];
        if (!pin) throw new Error('Kolom PIN TTE tidak ditemukan. ' + ringkas());
        setNilai(pin, job.pin); await tunggu(300);
        if (!pin.value) throw new Error('Kolom PIN tidak menerima isian.');
        const root = dlg || document;
        const tombol = [...root.querySelectorAll('button, [role=button], input[type=submit]')].filter(terlihat).filter(b => !/batal|tutup|cancel|close|kembali|lihat/i.test(teksEl(b)) && /(tte|tanda ?tangan|tandatangani|kirim|proses|konfirmasi|submit|^ok$|simpan|lanjut|sign)/i.test(teksEl(b)));
        const tb = tombol.find(b => /^(tte( file)?|tandatangani|konfirmasi|sign)$/i.test(teksEl(b))) || tombol[0];
        if (!tb) throw new Error('Tombol konfirmasi PIN tidak ditemukan. ' + ringkas());
        catat('  PIN diisi (disembunyikan), menekan "' + teksEl(tb) + '"');
        klik(tb);
        // Satu kali percobaan saja: PIN salah berulang bisa mengunci akun TTE.
        const hasil = await sampai(() => { const g = pesanGalat(); if (g) return { g }; if (!document.contains(pin) || !terlihat(pin)) return { ok: true }; return null; }, 90000, 300);
        if (!hasil) throw new Error('Tidak ada tanggapan setelah PIN dimasukkan (90 detik). Periksa layar Satu Kemenkeu. ' + ringkas());
        if (hasil.g) throw new Error('TTE ditolak: ' + hasil.g + ' (PIN tidak dicoba ulang otomatis).');
        await tunggu(3000);
        const g2 = pesanGalat(); if (g2) throw new Error('TTE ditolak: ' + g2);
    }

    // ---- penandatangan ----
    async function tambahPenandatangan(job) {
        let tb = cariTeks(/^\+?\s*Tambah Penandatangan$/i);
        if (!tb) { const tab = cariTeks(/^Penandatanganan\b/i); if (tab) { klik(tab); await tunggu(700); } tb = await sampai(() => cariTeks(/^\+?\s*Tambah Penandatangan$/i), 6000); }
        if (!tb) throw new Error('Tombol "Tambah Penandatangan" tidak ditemukan. ' + ringkas());
        klik(tb);
        let dlg = await sampai(() => dialogAtas(), 6000);
        const root = dlg || document;
        const cariOpsi = () => cariTeks(/^Pegawai Internal$/i, root) || cariTeks(/^Pegawai Internal$/i, document);
        let internal = await sampai(cariOpsi, 1500);
        if (!internal) {          // daftar belum terbuka: klik pemicu (tertulis "Unit Internal") lalu pilih "Pegawai Internal"
            const pemicu = cariTeks(/^Unit Internal$/i, root);
            if (pemicu) { klik(pemicu); internal = await sampai(cariOpsi, 4000); }
        }
        if (internal) {
            klik(internal.closest && internal.closest(KLIKABEL) && !internal.matches(KLIKABEL) ? internal.closest(KLIKABEL) : internal);
            await tunggu(900);
            const masihUnit = await sampai(() => !cariTeks(/^Pegawai Internal$/i, root) || cariTeks(/pegawai internal/i, root, { semua: true }).length, 1500);
            catat('  memilih Pegawai Internal');
        } else {
            const sel = [...root.querySelectorAll('select')].find(x => [...x.options].some(o => /pegawai internal/i.test(o.textContent)));
            if (sel) { const o = [...sel.options].find(o => /pegawai internal/i.test(o.textContent)); sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); await tunggu(500); catat('  memilih Pegawai Internal (select)'); }
            else throw new Error('Pilihan "Pegawai Internal" tidak ditemukan di dialog. ' + ringkas());
        }
        dlg = dialogAtas() || dlg;      // isi dialog bisa dibuat ulang setelah jenis penerima diganti
        const kolom = () => [...(dlg || document).querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), textarea')].filter(terlihat).filter(e => !e.readOnly && !e.disabled);
        const cari = await sampai(() => kolom().find(e => /cari|search|ketik/.test(labelDari(e))) || kolom().find(e => e.type === 'search'), 5000);
        if (!cari) throw new Error('Kolom pencarian pegawai tidak ditemukan. ' + ringkas());
        const kata = bersih(job.ppk).toLowerCase().split(' ').filter(Boolean);
        const kecocokan = () => [...document.querySelectorAll('[role=option], li, tr, [role=row], .v-list-item, .mat-option, .ant-select-item, .dropdown-item, [class*=option], [class*=item], label')].filter(terlihat).filter(e => { const t = bersih(e.textContent, 300).toLowerCase(); return kata.every(k => t.includes(k)); }).filter((e, i, a) => !a.some(x => x !== e && e.contains(x)));
        const kecocokan2 = () => {          // pohon/daftar tanpa tag baku: elemen terkecil yang memuat semua kata nama, naik ke baris yang punya kotak centang
            const leaf = [...(dlg || document).querySelectorAll('span, div, p, label, td, a, b, strong')].filter(terlihat).filter(e => !e.contains(cari) && kata.every(k => bersih(e.textContent, 300).toLowerCase().includes(k)) && ![...e.children].some(c => kata.every(k => bersih(c.textContent, 300).toLowerCase().includes(k))));
            return leaf.map(e => { let p = e; for (let i = 0; i < 5 && p; i++, p = p.parentElement) if (p.querySelector('input[type=checkbox], [role=checkbox]')) return p; return e; }).filter((e, i, a) => a.indexOf(e) === i);
        };
        await ketik(cari, job.ppk); enter(cari);
        let opsi = await sampai(() => { const c = kecocokan().filter(e => !e.contains(cari) && !(e.contains(dlg))); const d = c.length ? c : kecocokan2(); return d.length ? d : null; }, 10000);
        if (!opsi) { await ketik(cari, kata[0] || job.ppk); enter(cari); opsi = await sampai(() => { const c = kecocokan().filter(e => !e.contains(cari)); return c.length ? c : null; }, 8000); }
        if (!opsi) throw new Error('Pegawai "' + job.ppk + '" tidak muncul di hasil pencarian. ' + ringkas());
        if (job.ppkNip) { const nip = String(job.ppkNip).replace(/\D/g, ''); const berNip = opsi.filter(e => bersih(e.textContent, 400).replace(/\D/g, '').includes(nip)); if (berNip.length) { opsi = berNip; catat('  hasil dipersempit dengan NIP'); } }
        if (opsi.length > 1) catat('  ' + opsi.length + ' hasil cocok; memakai yang pertama: ' + bersih(opsi[0].textContent, 90));
        const pilih = opsi[0], cb = pilih.querySelector('input[type=checkbox], input[type=radio], [role=checkbox]');
        if (cb) { klik(terlihat(cb) ? cb : (cb.closest('label, span, div') || cb.parentElement || cb)); } else klik(pilih);
        await tunggu(700);
        { const c = cb || pilih.querySelector('input[type=checkbox]'); const on = c && (c.checked || c.getAttribute('aria-checked') === 'true'); if (c && !on) { klik(c.parentElement || c); await tunggu(500); } }
        const panelKanan = bersih((dlg || document).textContent, 1200).toLowerCase();
        if (!kata.every(k => panelKanan.includes(k))) catat('  peringatan: nama belum terlihat di dialog setelah dicentang');
        dlg = dialogAtas() || dlg;
        const sv = await sampai(() => { const b = cariTeks(/^Simpan$/i, dlg || document); return aktif(b) ? b : null; }, 6000);
        if (!sv) throw new Error('Tombol Simpan penandatangan nonaktif (pegawai belum terpilih?). ' + ringkas());
        klik(sv);
        await sampai(() => !dlg || !document.contains(dlg) || !terlihat(dlg), 12000);
        const g = pesanGalat(); if (g) throw new Error('Penandatangan ditolak: ' + g);
        await tunggu(3000);      // PDF dimuat ulang setelah penandatangan bertambah
    }

    // ---- download ----
    let hookCatatan = [];
    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data || !e.data.simabTteHook) return;
        const m = e.data;
        if (m.jenis === 'catatan') hookCatatan.push(m.catatan);
        else if (penunggu[m.jenis]) penunggu[m.jenis](m);
    });
    async function ambilUrl(url) {
        const r = await fetch(url, { credentials: 'include' });
        const b = await r.arrayBuffer(), u = new Uint8Array(b);
        if (String.fromCharCode.apply(null, u.slice(0, 5)).indexOf('%PDF') !== 0) throw new Error('tautan bukan PDF (' + r.status + ')');
        let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        return btoa(s);
    }
    async function unduh() {
        const tabUtama = cariTeks(/^File Utama$/i); if (tabUtama) { klik(tabUtama); await tunggu(600); }
        hookCatatan = [];
        const tunggu_ = new Promise((ok) => { penunggu.pdf = ok; penunggu.url = ok; });
        window.postMessage({ simabTteCmd: 'arm' }, '*');
        await tunggu(250);      // pesan arm diproses di tugas berikutnya; klik Download tidak boleh mendahuluinya
        try {
            await tekan(/^Download$/i, 6000, null, 'Download');
            const m = await Promise.race([tunggu_, tunggu(45000).then(() => null)]);
            if (!m) throw new Error('Berkas hasil TTE tidak tertangkap setelah menekan Download.' + (hookCatatan.length ? ' Jejak: ' + hookCatatan.slice(-5).join(' ; ') : ''));
            if (m.jenis === 'pdf') return m.base64;
            if (m.jenis === 'url') return await ambilUrl(m.url);
            throw new Error('jenis tangkapan tidak dikenal');
        } finally { window.postMessage({ simabTteCmd: 'disarm' }, '*'); delete penunggu.pdf; delete penunggu.url; }
    }

    // ---- alur utama ----
    let sibuk = false;
    async function proses(job, reqId) {
        const lapor = (o) => { try { chrome.runtime.sendMessage(Object.assign({ type: 'tte-hasil', reqId }, o)); } catch (e) { } };
        if (sibuk) { lapor({ status: 'galat', pesan: 'Masih ada proses TTE yang berjalan.' }); return; }
        sibuk = true; log = [];
        let langkahKini = '';
        const langkah = async (nama, fn) => {
            langkahKini = nama; catat('▶ ' + nama); lapor({ status: 'jalan', pesan: nama });
            try { const v = await fn(); catat('✓ ' + nama + (typeof v === 'string' && v.length < 80 ? ' (' + v + ')' : '')); return v; }
            catch (e) { catat('✗ ' + (e.message || e)); throw e; }
        };
        try {
            try { catat('Versi ekstensi: ' + chrome.runtime.getManifest().version + ' | ' + job.nama); } catch (e) { }
            const ambil = job.mode === 'ambil';      // hanya mengunduh dokumen ber-TTE dari Arsip (TTE sudah dikerjakan manual)
            if (!job.nama) throw new Error('Nama dokumen kosong.');
            if (!ambil && !job.pdfBase64) throw new Error('Data DNP kosong.');
            if (!ambil && !job.pin) throw new Error('PIN TTE kosong.');
            if (!ambil && !job.ppk) throw new Error('Nama PPK kosong.');
            if (!document.querySelector('nav, aside, header') && /login|sso|auth/i.test(location.href)) throw new Error('Belum login di Satu Kemenkeu. Login dulu di tab ini, lalu ulangi.');
            if (!/\/nadine\//.test(location.pathname)) {
                await langkah('Membuka Nadine > TTE Eksternal', async () => {
                    const t = await sampai(() => cariTeks(/^Nadine$/i) || cariTeks(/^TTE Eksternal\b/i), 6000);
                    if (!t) throw new Error('Menu Nadine tidak ditemukan. Buka Nadine > TTE Eksternal dulu.');
                    klik(t); await tunggu(1500);
                });
            }
            if (ambil) {
                await langkah('Halaman TTE Eksternal', async () => { await keDaftar('File TTE'); });
                await langkah('Tab Arsip', () => keDaftar('Arsip'));
                await langkah('Cari dokumen "' + job.nama + '" di Arsip', async () => {
                    const b = await sampai(() => barisUntuk(job.nama), 12000);
                    if (!b) throw new Error('Dokumen "' + job.nama + '" tidak ada di Arsip. Selesaikan TTE di Nadine lebih dulu (nama dokumen harus "' + job.nama + '").');
                    const st = bersih(b.textContent, 400);
                    if (!/berhasil/i.test(st)) { const ok = await sampai(() => { const x = barisUntuk(job.nama); return x && /berhasil/i.test(bersih(x.textContent, 400)); }, 60000, 500); if (!ok) throw new Error('Dokumen "' + job.nama + '" belum berstatus "Berhasil TTE".'); }
                });
                await langkah('Buka dokumen di Arsip (ikon mata)', () => bukaDokumen(job.nama, 'Arsip'));
                const bb = await langkah('Download dokumen', unduh);
                lapor({ status: 'sukses', pdf: bb, pesan: 'Dokumen ber-TTE berhasil diunduh dari Arsip.', log: log.join('\n') });
                return;
            }
            await langkah('Halaman TTE Eksternal', async () => { await keDaftar('File TTE'); });
            // Dokumen sama sudah ada? (proses sebelumnya terhenti) - lanjutkan dari tahap yang sesuai.
            let tahap = 'baru';
            if (barisUntuk(job.nama)) tahap = 'ada-file';
            else { await keDaftar('Arsip'); if (barisUntuk(job.nama)) tahap = 'ada-arsip'; await keDaftar('File TTE'); }
            if (tahap !== 'baru') catat('• Dokumen "' + job.nama + '" sudah ada di ' + (tahap === 'ada-arsip' ? 'Arsip' : 'File TTE') + ': melanjutkan dari sana.');
            if (tahap === 'baru') await langkah('Unggah DNP "' + job.nama + '"', () => unggah(job));
            if (tahap !== 'ada-arsip') {
                const barisFile = barisUntuk(job.nama);
                const sudahTte = barisFile && !/belum di tte/i.test(bersih(barisFile.textContent, 400)) && /tte/i.test(bersih(barisFile.textContent, 400));
                if (!sudahTte) {
                    await langkah('Buka dokumen (ikon mata)', () => bukaDokumen(job.nama, 'File TTE'));
                    await langkah('TTE File (PIN)', () => tteFile(job));
                } else catat('• Dokumen sudah di-TTE: melewati tahap PIN.');
                await langkah('Tab Arsip', () => keDaftar('Arsip'));
            } else await langkah('Tab Arsip', () => keDaftar('Arsip'));
            await langkah('Tunggu status Berhasil TTE', async () => {
                const ok = await sampai(() => { const b = barisUntuk(job.nama); return b && /berhasil/i.test(bersih(b.textContent, 400)); }, 90000, 500);
                if (!ok) throw new Error('Dokumen belum berstatus "Berhasil TTE" di Arsip setelah 90 detik. Periksa layar Satu Kemenkeu.');
            });
            await langkah('Buka dokumen di Arsip (ikon mata)', () => bukaDokumen(job.nama, 'Arsip'));
            await langkah('Tambah penandatangan: ' + job.ppk, () => tambahPenandatangan(job));
            const b64 = await langkah('Download dokumen', unduh);
            lapor({ status: 'sukses', pdf: b64, pesan: 'Dokumen ber-TTE berhasil diunduh.', log: log.join('\n') });
        } catch (e) {
            catat('Ringkasan layar: ' + ringkas());
            lapor({ status: 'galat', pesan: (e.message || String(e)), langkah: langkahKini, log: log.join('\n') });
        } finally { sibuk = false; }
    }
    try {
        chrome.runtime.onMessage.addListener((m, s, balas) => {
            if (!m) return;
            if (m.type === 'tte-ping') { balas({ ok: true }); return; }
            if (m.type === 'tte-jalankan') { balas({ ok: true }); proses(m.job, m.reqId); }
        });
    } catch (e) { }

    // ---- alat bantu: salin ringkasan layar (tanpa isi isian) ----
    if (document.body) {
        const tb = document.createElement('button');
        tb.textContent = 'SiMAB: salin struktur TTE'; tb.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483000;padding:5px 10px;font:11px sans-serif;background:#0071e3;color:#fff;border:0;border-radius:8px;opacity:.75;cursor:pointer';
        tb.onclick = () => {
            const t = ringkas() + '\n--- log terakhir ---\n' + log.join('\n');
            const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); tb.textContent = 'Tersalin'; } catch (e) { tb.textContent = 'Gagal menyalin'; }
            ta.remove(); setTimeout(() => { tb.textContent = 'SiMAB: salin struktur TTE'; }, 1500);
        };
        document.body.appendChild(tb);
    }
    self.__simabTteApi = { proses, cariTeks, ringkas };
})();
