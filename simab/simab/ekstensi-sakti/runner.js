// Pelaksana pengisian form "Mencatat Perintah Bayar" di SAKTI.
// TAHAP A (uji coba): mengisi sampai daftar detail COA, TIDAK pernah menekan Simpan/Ubah/Hapus.
(function () {
    const SK = self.__sk; if (!SK) return;
    const { terlihat, bersih, kumpulTeks, labelGeo, komponenEl, tunggu } = SK;
    const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const TERLARANG = /^(simpan|hapus|ubah)$/i;     // tahap uji: tombol ini tidak boleh ditekan

    let log = [];
    let akhir = { ok: false, pesan: '' };
    const catat = (t) => { log.push(t); const el = document.getElementById('sk-rn-log'); if (el) { el.textContent = log.join('\n'); el.scrollTop = el.scrollHeight; } };

    async function sampai(fn, ms, langkah) {
        const t0 = Date.now();
        while (Date.now() - t0 < (ms || 5000)) { const v = fn(); if (v) return v; await tunggu(langkah || 100); }
        return null;
    }
    function klik(el) {
        try { el.scrollIntoView({ block: 'center' }); } catch (e) { }
        ['mousedown', 'mouseup', 'click'].forEach(t => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
    }
    function isiNilai(el, v) {
        el.focus();
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
        ['input', 'keyup', 'change', 'blur'].forEach(t => el.dispatchEvent(t === 'keyup' ? new KeyboardEvent(t, { bubbles: true }) : new Event(t, { bubbles: true })));
    }
    // Isian angka bertopeng (mis. Jumlah di dialog potongan): ketik per digit dengan peristiwa papan ketik lengkap agar model Angular ikut terisi
    async function ketikAngka(el, v) {
        v = String(v);
        const digit = () => el.value.replace(/\D/g, '');
        const set = (x) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, x);
        const tombol = (key, code, tipe) => el.dispatchEvent(new KeyboardEvent(tipe, { key, code, bubbles: true, cancelable: true }));
        el.focus(); el.select && el.select();
        set(''); el.dispatchEvent(new Event('input', { bubbles: true }));
        for (const ch of v) {
            tombol(ch, 'Digit' + ch, 'keydown'); tombol(ch, 'Digit' + ch, 'keypress');
            set(digit() + ch);
            el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
            tombol(ch, 'Digit' + ch, 'keyup');
            await tunggu(90);
        }
        // Topeng angka SAKTI tidak memasukkan digit terakhir ke modelnya (terbukti: 4550 tersimpan 455, tombol End tidak membantu).
        // Akali: ketik satu digit pancingan, lalu kembalikan tampilan ke angka semula dengan peristiwa input (bukan tombol), sehingga model sudah memuat semua digit asli.
        await tunggu(150);
        { const ch = '0'; tombol(ch, 'Digit' + ch, 'keydown'); tombol(ch, 'Digit' + ch, 'keypress'); set(digit() + ch); el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' })); tombol(ch, 'Digit' + ch, 'keyup'); }
        await tunggu(250);
        set(v); el.dispatchEvent(new Event('input', { bubbles: true }));
        await tunggu(250);
        el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true })); el.blur && el.blur();
        await tunggu(500);
    }
    // Akar pencarian: dialog paling atas yang terlihat, kalau tidak ada = seluruh halaman
    function akar() { const d = [...document.querySelectorAll('.ui-dialog')].filter(terlihat); return d.length ? d[d.length - 1] : document; }
    function tombolCari(teks, root) {
        const t = String(teks);
        if (TERLARANG.test(t)) throw new Error('Tombol "' + t + '" dilarang di tahap uji coba.');
        return [...(root || akar()).querySelectorAll('button')].filter(terlihat).find(b => bersih(b.textContent, 40).toLowerCase() === t.toLowerCase());
    }
    async function tekanTombol(teks, root) {
        const b = await sampai(() => tombolCari(teks, root), 5000);
        if (!b) throw new Error('Tombol "' + teks + '" tidak ditemukan.');
        klik(b);
    }
    // Cari komponen/isian berdasarkan label
    function temukan(labelRe, jenis, root) {
        const r = root || akar(), teks = kumpulTeks(r);
        const sel = jenis === 'dropdown' ? 'p-dropdown' : jenis === 'kalender' ? 'p-calendar' : 'input, textarea';
        // Halaman utama: isian di bawah judul "Cari Perintah Bayar" (kotak pencarian, ada juga yang berlabel "Uraian") bukan form rekam.
        let batasBawah = Infinity;
        if (r === document && jenis === 'teks') { const hs = teks.filter(c => /^Cari Perintah Bayar$/i.test(c.t)); if (hs.length) batasBawah = Math.max(...hs.map(c => c.y1)); }
        for (const el of r.querySelectorAll(sel)) {
            if (!terlihat(el)) continue;
            if (batasBawah !== Infinity && el.getBoundingClientRect().top >= batasBawah - 2) continue;
            if (r === document && el.closest('.ui-dialog')) continue;          // halaman utama: abaikan isi dialog
            const inp = el.matches('input, textarea') ? el : el.querySelector('input, textarea');
            if (!inp) continue;
            if (jenis === 'teks' && komponen(inp)) continue;
            const lb = labelGeo(inp, teks);
            if (labelRe.test(lb)) return { el, inp, label: lb };
        }
        return null;
    }
    function komponen(el) { const p = komponenEl(el); return p && !/^P-CHECKBOX$/i.test(p.tagName) ? p : null; }

    async function pilihDropdown(labelRe, itemRe, root, longgar) {
        const f = await sampai(() => temukan(labelRe, 'dropdown', root), 4000);
        if (!f) throw new Error('Dropdown "' + labelRe + '" tidak ditemukan.');
        { const lab0 = f.el.querySelector('.ui-dropdown-label'); const t0 = bersih(lab0 ? lab0.textContent : '', 80); if (t0 && itemRe.test(t0)) return t0 + ' (sudah terpilih)'; }
        if (f.inp.disabled) await sampai(() => !f.inp.disabled, 4000);     // sebagian dropdown baru terbuka setelah dropdown sebelumnya dipilih
        if (f.inp.disabled) throw new Error('Dropdown "' + f.label + '" masih terkunci.');
        const sebelum = bersih((f.el.querySelector('.ui-dropdown-label') || {}).textContent || '', 80);
        klik(f.el.querySelector('.ui-dropdown') || f.el);
        const li = await sampai(() => [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li')].filter(terlihat).find(x => itemRe.test(x.textContent)), 4000);
        if (!li) { klik(f.el.querySelector('.ui-dropdown') || f.el); throw new Error('Pilihan ' + itemRe + ' tidak ada di "' + f.label + '".'); }
        klik(li);
        await tunggu(500);
        const lab = f.el.querySelector('.ui-dropdown-label');
        const tampil = bersih(lab ? lab.textContent : f.el.textContent, 80);
        // longgar: sebagian dropdown (Provinsi/Kabupaten) hanya menampilkan kode (mis. "22"), jadi cukup bila label berubah dari placeholder.
        if (!itemRe.test(tampil) && !(longgar && tampil && tampil !== sebelum && !/^--/.test(tampil))) throw new Error('"' + f.label + '" tidak berubah (tampil: ' + tampil + ').');
        return tampil;
    }
    async function pilihRadio(nama, labelRe) {
        const kandidat = [...document.querySelectorAll('p-radiobutton')].filter(terlihat).find(p => { const i = p.querySelector('input'); return i && i.name === nama && labelRe.test(bersih(p.textContent, 30)); });
        if (!kandidat) throw new Error('Pilihan radio ' + labelRe + ' tidak ditemukan.');
        const i = kandidat.querySelector('input');
        if (i.checked) return;      // sudah terpilih (mis. diisi otomatis oleh SAKTI): tidak perlu diklik
        if (i.disabled) await sampai(() => !i.disabled || i.checked, 8000, 200);     // form baru dibuka: radio sering terkunci sebentar
        if (i.checked) return;
        if (i.disabled) {
            const lain = [...document.querySelectorAll('p-radiobutton')].filter(terlihat).map(p => ({ i: p.querySelector('input'), t: bersih(p.textContent, 20) })).find(o => o.i && o.i.name === nama && o.i.checked);
            throw new Error('Pilihan radio ' + labelRe + ' terkunci' + (lain ? ' (SAKTI sudah memilih "' + lain.t + '" dan tidak bisa diubah)' : ' dan tidak ada pilihan lain yang terpilih') + '.');
        }
        klik(kandidat.querySelector('.ui-radiobutton-box') || kandidat.querySelector('label') || kandidat);
        await tunggu(300);
        if (!i.checked) throw new Error('Radio ' + labelRe + ' tidak terpilih.');
    }
    // Kalender PrimeNG hanya memproses input yang didahului keydown -> ketik per karakter.
    async function ketik(inp, teks) {
        inp.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, ''); inp.dispatchEvent(new Event('input', { bubbles: true }));
        let sofar = '';
        for (const ch of String(teks)) {
            inp.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
            sofar += ch; setter.call(inp, sofar);
            inp.dispatchEvent(new InputEvent('input', { data: ch, inputType: 'insertText', bubbles: true }));
            inp.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
            await tunggu(15);
        }
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        inp.dispatchEvent(new Event('blur', { bubbles: true }));
    }
    async function isiTeks(labelRe, nilai, jenis, root) {
        const f = await sampai(() => temukan(labelRe, jenis || 'teks', root), 4000);
        if (!f) {
            const lab = kumpulTeks(root || akar()).filter(c => /tanggal|uraian|npwp|jenis/i.test(c.t)).slice(0, 8).map(c => c.t + '@' + Math.round(c.y1)).join(', ');
            catat('  diag: p-calendar terlihat=' + [...document.querySelectorAll('p-calendar')].filter(terlihat).length + ', dialog terbuka=' + [...document.querySelectorAll('.ui-dialog')].filter(terlihat).length + ', label dekat: ' + lab);
        }
        if (!f) throw new Error('Isian "' + String(labelRe).replace(/^\/\^?|\$?\/[a-z]*$/g, '') + '" tidak ditemukan.');
        if (f.inp.disabled || f.inp.readOnly) throw new Error('Isian "' + f.label + '" terkunci.');
        if (jenis === 'kalender') await ketik(f.inp, String(nilai)); else isiNilai(f.inp, String(nilai));
        await tunggu(400);
        if (bersih(f.inp.value, 200) !== bersih(String(nilai), 200)) throw new Error('Isian "' + f.label + '" tidak menerima nilai (berisi: ' + f.inp.value + ').');
        return f;
    }
    function tglSakti(v) {                          // "2026-11-30" atau "30 Nov 2026" -> "30 Nov 2026"
        const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? (m[3] + ' ' + BULAN[parseInt(m[2], 10) - 1] + ' ' + m[1]) : String(v);
    }
    function barisTabel(root) {
        return [...root.querySelectorAll('tbody tr')].filter(terlihat).map(tr => [...tr.cells].map(td => bersih(td.textContent, 70))).filter(c => c.join('').length > 0 && !/data kosong/i.test(c.join(' ')));
    }

    // ---- langkah yang dipakai ulang (detail pertama maupun detail tambahan dalam satu SPBy) ----
    const dialogDengan = (re) => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => re.test(d.textContent));
    const simpanDi = (d) => [...d.querySelectorAll('button')].filter(terlihat).filter(b => /^\s*Simpan\s*$/i.test(b.textContent) && !b.disabled).pop();

    // Pilih baris di popup "Cari Detail COA" untuk satu detail. job: {jumlah, petunjukItem, ordinal, kembar, lok, uraian, selaluCek, itemUraian, itemPagu}
    async function pilihDetailCOA(job) {
        const dp = dialogDengan(/Pendetailan COA/i);
        const kode = temukan(/^Kode COA/i, 'teks', dp);
        if (kode && kode.inp.value.trim() && !job.__paksaPilih) return 'Kode COA sudah terisi (dilewati): ' + bersih(kode.inp.value, 70);
        let cari = dialogDengan(/Cari Detail COA/i);
        if (!cari) {
            const nl = temukan(/^Nilai\s*:?$/i, 'teks', dp);
            if (nl && (nl.inp.disabled || nl.inp.readOnly)) {
                const tb0 = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\s*Tambah\s*$/i.test(b.textContent) && !b.disabled);
                if (tb0) { catat('  menekan Tambah (membuka baris detail baru) sebelum memilih'); klik(tb0); await tunggu(800); }
            }
            const tb = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\.{2,}$/.test(bersih(b.textContent, 10)));
            if (!tb) throw new Error('Tombol "..." di sebelah Kode COA tidak ditemukan.');
            klik(tb);
            cari = await sampai(() => dialogDengan(/Cari Detail COA/i), 6000);
            if (!cari) throw new Error('Popup Cari Detail COA tidak muncul.');
            await tunggu(1200);
        }
        const sorot = [...cari.querySelectorAll('tbody tr')].filter(terlihat).find(t => /highlight|selected/i.test(t.className));
        const itemSorot = sorot ? bersih(sorot.cells[3] ? sorot.cells[3].textContent : '', 90) : '';
        const basi = !!itemSorot && (job.__hindari || []).includes(itemSorot);   // sorotan sisa detail sebelumnya dalam SPBy yang sama
        if (basi) catat('  sorotan lama (' + itemSorot + ') adalah detail sebelumnya: diabaikan');
        if (sorot && !basi) { catat('  memakai baris yang sudah Anda pilih'); job.__item = itemSorot; await tekanTombol('Ok', cari); await tunggu(1000); return 'dipilih (dari sorotan Anda)'; }
        if (job.itemUraian) {
            const kotak = [...cari.querySelectorAll('input')].filter(terlihat).find(i => /kategori/i.test(i.placeholder || ''));
            if (kotak) { isiNilai(kotak, job.itemUraian); await tunggu(200); const bc = tombolCari('Cari', cari); if (bc) { klik(bc); await tunggu(1500); } }
        }
        const bacaHalaman = () => [...cari.querySelectorAll('tbody tr')].filter(terlihat).map(tr => ({ tr, c: [...tr.cells].map(td => bersih(td.textContent, 90)) })).filter(o => o.c.join('').length > 0 && !/data kosong/i.test(o.c.join(' ')));
        const tombolHal = (nama) => cari.querySelector('.ui-paginator-' + nama + ':not(.ui-state-disabled)');
        const semua = []; let sebelumnya = '';
        for (let h = 0; h < 10; h++) {
            const pg = bacaHalaman(); const ciri = pg.map(o => o.c.join('|')).join('#');
            if (ciri === sebelumnya) break; sebelumnya = ciri;
            pg.forEach(o => semua.push({ c: o.c, hal: h }));
            const nx = tombolHal('next'); if (!nx) break; klik(nx); await tunggu(600);
        }
        catat('  ' + semua.length + ' detail terbaca:'); semua.slice(0, 15).forEach(o => catat('   - ' + o.c.slice(3).join(' | ')));
        const p = self.__skPilih.pilihBaris(semua, job);
        if (p.ragu) throw new Error('RAGU: ' + p.alasan + ' Pilih sendiri barisnya di popup (sorot), lalu Lanjutkan.');
        catat('  dipilih: ' + p.baris.c.slice(3).join(' | ') + ' (' + p.alasan + ')');
        job.__item = p.baris.c[3];
        const awal = cari.querySelector('.ui-paginator-first'); if (awal) { klik(awal); await tunggu(600); }
        for (let i = 0; i < p.baris.hal; i++) { const nx = tombolHal('next'); if (nx) { klik(nx); await tunggu(600); } }
        const tr = bacaHalaman().find(o => o.c.join('|') === p.baris.c.join('|'));
        if (!tr) throw new Error('RAGU: baris terpilih tidak ditemukan ulang di popup. Pilih sendiri barisnya.');
        klik(tr.tr.cells[0]); await tunggu(300);
        await tekanTombol('Ok', cari); await tunggu(1000);
        return 'dipilih';
    }

    // Isi kolom Nilai di dialog Pendetailan COA untuk satu detail.
    async function isiNilaiDetail(job) {
        const dp = dialogDengan(/Pendetailan COA/i); if (!dp) throw new Error('Dialog Pendetailan COA tidak terbuka.');
        const kunci = (x) => x.disabled || x.readOnly;
        const daftar = () => [...dp.querySelectorAll('input, textarea')].filter(terlihat).map(i => '   · ' + bersih(labelGeo(i, kumpulTeks(dp)), 40) + ' = "' + bersih(i.value, 40) + '"' + (kunci(i) ? ' [terkunci]' : ''));
        let f = await sampai(() => temukan(/^Nilai\s*:?$/i, 'teks', dp), 4000);
        if (!f) { catat('  isian di dialog:'); daftar().forEach(catat); throw new Error('Isian Nilai tidak ditemukan.'); }
        if (kunci(f.inp)) {
            catat('  Nilai terkunci; mencoba tombol Tambah di dialog Pendetailan');
            const tb = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\s*Tambah\s*$/i.test(b.textContent) && !b.disabled);
            if (tb) { klik(tb); await tunggu(800); f = temukan(/^Nilai\s*:?$/i, 'teks', dp) || f; }
        }
        if (kunci(f.inp)) { catat('  isian di dialog:'); daftar().forEach(catat); throw new Error('Isian Nilai masih terkunci (lihat daftar isian di atas).'); }
        // Beberapa detail: SAKTI menjumlah Nilai antar-detail. Bila diisi lewat setter biasa, modelnya bertipe teks sehingga
        // jumlah akun jadi gabungan teks (1.991.000 + 84.000 + 1.250.000 -> 1.991.000.840.001.250.000). Ketik per digit agar tipenya angka.
        if (job.details && job.details.length > 1) await ketikAngka(f.inp, String(job.jumlah)); else isiNilai(f.inp, String(job.jumlah));
        await tunggu(400);
        if (f.inp.value.replace(/\D/g, '') !== String(job.jumlah).replace(/\D/g, '')) throw new Error('Nilai tidak diterima (berisi: ' + f.inp.value + ').');
        const kd = temukan(/^Kode COA/i, 'teks', dp);
        if (kd && !kd.inp.value.trim()) catat('  ! PERHATIAN: Kode COA di Detail COA masih kosong (detail belum menempel)');
        else if (kd) catat('  Kode COA terisi: ' + bersih(kd.inp.value, 60));
        const sisa = temukan(/Sisa Pagu/i, 'teks', dp);
        return f.inp.value + (sisa ? ' | Sisa Pagu: ' + sisa.inp.value : '');
    }

    // Tekan Simpan di form utama lalu baca No. Perintah Bayar baru (dipakai alur biasa dan alur perjalanan dinas).
    async function simpanFormUtama() {
                if ([...document.querySelectorAll('.ui-dialog')].some(terlihat)) throw new Error('Masih ada dialog terbuka; tutup dulu.');
                const pola = /\d{5}\/PB\/\d+\/\d{4}/g;
                const ambil = () => new Set((document.body.innerText.match(pola) || []));
                const sebelum = ambil();
                catat('  nomor yang sudah ada sebelum Simpan: ' + sebelum.size);
                const b = [...document.querySelectorAll('button')].filter(terlihat).filter(x => !x.closest('.ui-dialog') && /^\s*Simpan\s*$/i.test(x.textContent) && !x.disabled).pop();
                if (!b) throw new Error('Tombol Simpan form utama tidak ditemukan/nonaktif.');
                klik(b);
                let baru = null, pesanTerakhir = '';
                for (let i = 0; i < 20 && !baru; i++) {
                    await tunggu(700);
                    const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat);
                    if (dlg.length) {
                        const top = dlg[dlg.length - 1], tk = [...top.querySelectorAll('button')].filter(terlihat);
                        const ya = tk.find(x => /^\s*(ya|yes|ok|oke|lanjut|simpan)\s*$/i.test(x.textContent) && !x.disabled);
                        if (ya && /simpan|yakin|konfirmasi/i.test(top.textContent) && !/Pendetailan|Akun Belanja/i.test(top.textContent)) { catat('  konfirmasi: "' + bersih(top.textContent, 100) + '" -> klik ' + bersih(ya.textContent, 15)); klik(ya); await tunggu(1500); continue; }
                    }
                    if (dlg.length) { catat('  dialog muncul: ' + bersih(dlg[dlg.length - 1].textContent, 160) + ' | tombol: ' + [...dlg[dlg.length - 1].querySelectorAll('button')].filter(terlihat).map(x => bersih(x.textContent, 20)).join(', ')); throw new Error('Ada dialog konfirmasi setelah Simpan. Berhenti; kirim tangkapan layar.'); }
                    const msg = [...document.querySelectorAll('.ui-growl-message, .ui-toast-message, .ui-messages, [class*="toast"]')].filter(terlihat).map(x => bersih(x.textContent, 120)).filter(Boolean);
                    if (msg.length) { pesanTerakhir = [...new Set(msg.join(' | ').replace(/Sakti\s*\|\s*Peringatan\s*\|?\s*/gi, '').split(/\s*\|\s*/))].join(' | '); } if (msg.length && i % 3 === 0) catat('  pesan SAKTI: ' + msg.join(' | '));
                    baru = [...ambil()].find(n => !sebelum.has(n)) || null;
                    if (!baru && i === 8) { const c = [...document.querySelectorAll('button')].filter(terlihat).find(x => !x.closest('.ui-dialog') && /^\s*Cari\s*$/i.test(x.textContent)); if (c) { catat('  menekan Cari untuk menyegarkan daftar'); klik(c); } }
                }
                if (!baru) throw new Error('Nomor Perintah Bayar baru tidak terdeteksi' + (pesanTerakhir ? ' (pesan SAKTI: ' + pesanTerakhir.slice(0, 200) + ')' : '') + '. Periksa SAKTI (mungkin sudah tersimpan).');
                const spby = 'SPBy-' + parseInt(baru.slice(0, 5), 10);
                self.__skHasil = { nomor: baru, spby };
                catat('  nomor baru: ' + baru + '  =>  ' + spby);
                return spby;
    }


    // ===== Perjalanan dinas (akun 524): Interkoneksi Non Bast = E Perjadin, pilih No Dok (DNPD) dari popup, uraian, simpan =====
    const normDok = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9\/]/g, '');
    const angka = (t) => String(t || '').replace(/,\d{1,2}$/, '').replace(/\D/g, '');
    function snapshotForm(root) {
        const teks = kumpulTeks(root);
        return [...root.querySelectorAll('input, textarea, p-dropdown')].filter(terlihat).filter(e => !e.closest('.ui-paginator') && !(e.tagName === 'INPUT' && e.closest('p-dropdown'))).map(e => {
            const i = e.matches('p-dropdown') ? (e.querySelector('input') || e) : e;
            const v = e.matches('p-dropdown') ? bersih((e.querySelector('.ui-dropdown-label') || e).textContent, 40) : bersih(i.value, 40);
            return '   · ' + bersih(labelGeo(i, teks) || '?', 32) + ' = "' + v + '"' + ((i.disabled || i.readOnly) ? ' [terkunci]' : '');
        }).slice(0, 30);
    }
    async function pilihDokPerjadin(job) {
        const dlg = await sampai(() => dialogDengan(/E-?\s*Perjadin|Uang Muka/i), 8000);
        if (!dlg) throw new Error('Popup Uang Muka E-Perjadin tidak terbuka setelah memilih Interkoneksi.');
        const target = normDok(job.perjadin.noDok), total = angka(job.perjadin.total);
        const hKolom = () => [...dlg.querySelectorAll('thead th')].findIndex(th => /jumlah/i.test(th.textContent));
        const nilaiBaris = (o) => { const kolomJml = hKolom(); const c = kolomJml >= 0 ? o.c[kolomJml] : ''; if (c && /\d/.test(c)) return c; return o.c.find(x => /^(Rp\.?\s*)?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(x)) || ''; };
        const bacaHalaman = () => [...dlg.querySelectorAll('tbody tr')].filter(terlihat).map(tr => ({ tr, c: [...tr.cells].map(td => bersih(td.textContent, 120)) })).filter(o => o.c.join('').length > 0 && !/data kosong|tidak ada data/i.test(o.c.join(' ')));
        const tombolHal = (nama) => dlg.querySelector('.ui-paginator-' + nama + ':not(.ui-state-disabled)');
        const adaBaris = await sampai(() => bacaHalaman().length > 0, 12000, 300);   // isi tabel dimuat setelah popup terbuka
        if (!adaBaris) catat('  tabel popup masih kosong setelah 12 dtk (kolom: ' + [...dlg.querySelectorAll('th')].map(t => bersih(t.textContent, 20)).join(' | ') + ')');
        await tunggu(500);
        const awal = dlg.querySelector('.ui-paginator-first'); if (awal && !awal.classList.contains('ui-state-disabled')) { klik(awal); await tunggu(600); }
        const terbaca = []; let ketemu = null, sebelumnya = null;
        for (let h = 0; h < 12 && !ketemu; h++) {
            const pg = bacaHalaman(); const ciri = pg.map(o => o.c.join('|')).join('#');
            if (ciri === sebelumnya) break; sebelumnya = ciri;
            for (const o of pg) {
                const dok = o.c.find(x => /DNPD-?\s*\d+/i.test(x)) || '';
                o.nilai = nilaiBaris(o);
                terbaca.push((dok || o.c.slice(0, 3).join(' ')) + ' | ' + (o.nilai || '?'));
                if (!ketemu && normDok(dok) === target) ketemu = o;
            }
            if (ketemu) break;
            const nx = tombolHal('next'); if (!nx) break; klik(nx); await tunggu(700);
        }
        catat('  ' + terbaca.length + ' dokumen terbaca di popup:'); terbaca.slice(0, 15).forEach(t => catat('   - ' + t));
        if (!ketemu) { job.__pjPilih = true; throw new Error('RAGU: Dokumen ' + job.perjadin.noDok + ' tidak ditemukan di popup Uang Muka E-Perjadin (mungkin belum diinput di e-Perjadin, atau PPK berbeda). Pilih sendiri barisnya di popup SAKTI lalu klik Pilih, kemudian Lanjutkan.'); }
        const nilai = ketemu.nilai;
        if (total && nilai && angka(nilai) !== total) { job.__pjPilih = true; throw new Error('RAGU: Jumlah dokumen ' + job.perjadin.noDok + ' di SAKTI (' + nilai + ') berbeda dari DNP (' + job.perjadin.total + '). Periksa dulu; bila memang benar, pilih sendiri barisnya lalu Lanjutkan.'); }
        let btn = [...ketemu.tr.querySelectorAll('button')].filter(terlihat).find(b => /pilih/i.test(b.textContent) && !b.disabled);
        if (!btn && job.cara === 'LS') {      // dialog "Ambil Data Tagihan Interkoneksi": klik baris, lalu tombol Pilih di kaki dialog
            klik(ketemu.tr.cells[0] || ketemu.tr); await tunggu(500);
            btn = [...dlg.querySelectorAll('button')].filter(terlihat).find(b => /^\s*Pilih\s*$/i.test(b.textContent) && !b.disabled && !b.closest('tbody'));
        }
        if (!btn) throw new Error('Tombol Pilih pada baris ' + job.perjadin.noDok + ' tidak ditemukan/nonaktif.');
        klik(btn);
        const tutup = await sampai(() => !dialogDengan(/E-?\s*Perjadin|Uang Muka/i), 6000);
        if (!tutup) { job.__pjPilih = true; throw new Error('RAGU: Popup E-Perjadin masih terbuka setelah menekan Pilih. Periksa pesan di SAKTI lalu Lanjutkan.'); }
        job.__pjPilih = true;
        return 'dipilih ' + job.perjadin.noDok;
    }
    async function jalankanPerjadin(job) {
        log = []; akhir = { ok: false, pesan: 'belum selesai' }; const mulai = Date.now();
        try { catat('Versi ekstensi: ' + chrome.runtime.getManifest().version + ' | Perjalanan dinas | ' + job.perjadin.noDok + ' | total ' + job.perjadin.total); } catch (e) { }
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            if (!/Mencatat Perintah Bayar/i.test(document.title) && !document.body.innerText.includes('Detail Perintah Bayar')) throw new Error('Buka dulu menu Pembayaran > RUH Pembayaran > Mencatat Perintah Bayar.');
            if (!job.__pjPilih) {
                await langkah('Klik Rekam', async () => {
                    const b = tombolCari('Rekam', document); if (!b) throw new Error('Tombol Rekam tidak ada.');
                    if (b.disabled) return 'sudah dalam mode rekam (tombol Rekam nonaktif)';
                    klik(b);
                    const t = await sampai(() => { const f = temukan(/Tanggal Perintah Bayar/i, 'kalender', document); return f && !f.inp.disabled ? f : null; }, 6000);
                    if (!t) throw new Error('Form tidak terbuka setelah Rekam.'); return 'form terbuka';
                });
                await langkah('Interkoneksi Non Bast = E Perjadin', () => pilihDropdown(/Interkoneksi/i, /E[\s-]*Perjadin/i, document));
                await tunggu(900);
                await langkah('Popup Uang Muka E-Perjadin: pilih ' + job.perjadin.noDok, () => pilihDokPerjadin(job));
            } else catat('• Dokumen E-Perjadin sudah dipilih (melanjutkan).');
            await langkah('Tunggu data dokumen terisi ke form (Lokasi, Output, Detail Data)', async () => {
                const nilaiTotal = () => { const f = temukan(/Jumlah Total Belanja/i, 'teks', document); return f ? angka(f.inp.value) : ''; };
                const lab = (re) => { const f = temukan(re, 'dropdown', document); const l = f && f.el.querySelector('.ui-dropdown-label'); return l ? bersih(l.textContent, 60) : ''; };
                const siap = () => { const t = nilaiTotal(); return (t && /[1-9]/.test(t)) || /^\d/.test(lab(/^Lokasi$/i)); };
                const ok = await sampai(siap, 25000, 500);
                await tunggu(1200);
                return ok ? 'terisi (Jumlah Total Belanja ' + (nilaiTotal() || '?') + ', Output "' + lab(/^KRO$|Output/i) + '", Lokasi "' + lab(/^Lokasi$/i) + '")' : 'belum terlihat terisi setelah 25 dtk; lanjut (cek log isian di bawah)';
            });
            await tunggu(1500);
            await langkah('Isian form setelah dokumen dipilih', async () => { const d = snapshotForm(document); d.forEach(catat); return d.length + ' isian terbaca'; });
            await langkah('Tanggal Perintah Bayar (diisi bila masih kosong)', async () => {
                const f = temukan(/Tanggal Perintah Bayar/i, 'kalender', document);
                if (f && f.inp.value && f.inp.value.trim()) return 'sudah terisi: ' + f.inp.value;
                const g = await isiTeks(/Tanggal Perintah Bayar/i, tglSakti(job.tanggal), 'kalender', document); return g.inp.value;
            });
            await langkah('Jenis Perintah Bayar (dipilih bila belum ada)', async () => {
                const rb = [...document.querySelectorAll('p-radiobutton')].filter(terlihat).filter(p => { const i = p.querySelector('input'); return i && i.name === 'rbJenisPerintahBayar'; });
                if (rb.some(p => { const i = p.querySelector('input'); return i && i.checked; })) return 'sudah terpilih';
                await pilihRadio('rbJenisPerintahBayar', new RegExp('^' + job.jenis + '$', 'i')); return job.jenis;
            });
            await langkah('Uraian = teks opsi 1 SiMAB', async () => {
                const h = kumpulTeks(document).find(c => /^Cari Perintah Bayar$/i.test(c.t)), batas = h ? h.y1 : Infinity;
                const teksH = kumpulTeks(document);
                const tas = [...document.querySelectorAll('textarea')].filter(x => terlihat(x) && !x.closest('.ui-dialog') && x.getBoundingClientRect().top < batas - 2);
                let f = null;
                const urai = tas.find(x => /^Uraian/i.test(bersih(labelGeo(x, teksH) || '', 30)));
                if (urai) f = { inp: urai }; else if (tas.filter(x => !x.disabled && !x.readOnly).length === 1) f = { inp: tas.filter(x => !x.disabled && !x.readOnly)[0] };
                if (!f) f = await sampai(() => temukan(/^Uraian$/i, 'teks', document), 3000);
                if (!f) throw new Error('Isian Uraian tidak ditemukan.');
                if (f.inp.disabled || f.inp.readOnly) await sampai(() => !f.inp.disabled && !f.inp.readOnly, 8000, 400);   // form sempat dimuat ulang setelah pilih WP
                if (f.inp.disabled || f.inp.readOnly) throw new Error('Isian Uraian terkunci.');
                isiNilai(f.inp, job.uraian); await tunggu(400);
                if (bersih(f.inp.value, 400) !== bersih(job.uraian, 400)) throw new Error('Uraian tidak diterima utuh (berisi: ' + bersih(f.inp.value, 80) + ').');
                return 'terisi';
            });
            if (job.simpanAkhir === false) { akhir = { ok: true }; catat('\n■ Selesai (simpanAkhir=false): Simpan form utama TIDAK ditekan.'); return log.join('\n'); }
            if (typeof job.__sebelumSimpan === 'function') await langkah('Pasang dokumen ke form SAKTI', async () => { try { return await job.__sebelumSimpan(); } catch (e) { job.__dokGagal = e.message; return 'GAGAL (dilewati, SPBy tetap disimpan): ' + e.message; } });
            await langkah('Simpan form utama & baca No. Perintah Bayar', simpanFormUtama);
            akhir = { ok: true, nomor: (self.__skHasil || {}).nomor, spby: (self.__skHasil || {}).spby };
            catat('\n■ Selesai (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). Perintah bayar perjalanan dinas tersimpan di SAKTI.');
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }


    // ===== Perjalanan dinas dengan LS: Pembayaran > RUH Pembayaran > Catat/Ubah SPP (Jenis SPP 200 > 230 > 237, Interkoneksi Tagihan, E-Perjadin) =====
    const halamanSpp = () => ({ ada: () => document.body.innerText.includes('Jenis SPP') && /Catat\/Ubah SPP/i.test(document.body.innerText), urutan: [/^Pembayaran$/i, /^RUH Pembayaran$/i, /^Catat\/Ubah SPP$/i], kotak: 'Catat/Ubah SPP' });
    const bacaBarisSpp = () => {
        const ambil = (saring) => [...document.querySelectorAll('tbody tr')].filter(saring).filter(tr => !tr.closest('.ui-dialog')).map(tr => {
            const c = [...tr.cells].map(td => bersih(td.textContent, 80));
            const k = c.findIndex(x => /^\d{3,}\s*[A-Z]$/i.test(x)); if (k < 0) return null;
            c[k] = c[k].replace(/\s+/g, ''); if (k > 0) { const [n] = c.splice(k, 1); c.unshift(n); } return c;
        }).filter(Boolean);
        const a = ambil(terlihat); return a.length ? a : ambil(() => true);
    };
    async function jalankanPerjadinLS(job) {
        log = []; akhir = { ok: false, pesan: 'belum selesai' }; const mulai = Date.now();
        try { catat('Versi ekstensi: ' + chrome.runtime.getManifest().version + ' | Perjalanan dinas LS | ' + job.perjadin.noDok + ' | total ' + job.perjadin.total); } catch (e) { }
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        const utama = () => [...document.querySelectorAll('select')].filter(terlihat).filter(s => !s.closest('.ui-dialog') && !s.closest('#sk-mn'));
        const pilihSelect = async (i, re, nama) => {
            const t0 = Date.now();
            while (Date.now() - t0 < 8000) {
                const s = utama()[i];
                if (s) { const o = [...s.options].find(x => re.test(x.textContent)); if (o) { if (s.selectedOptions[0] === o) return bersih(o.textContent, 60) + ' (sudah terpilih)'; s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); await tunggu(700); return bersih(o.textContent, 60); } }
                else {      // bukan <select> asli: dropdown PrimeNG urutan ke-i
                    const dd = [...document.querySelectorAll('.ui-dropdown')].filter(terlihat).filter(d => !d.closest('.ui-dialog'))[i];
                    if (dd) { klik(dd); const li = await sampai(() => [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li')].filter(terlihat).find(x => re.test(x.textContent)), 3000); if (li) { klik(li); await tunggu(700); return bersih(li.textContent, 60); } klik(dd); }
                }
                await tunggu(400);
            }
            throw new Error('Pilihan ' + nama + ' tidak ditemukan pada isian Jenis SPP ke-' + (i + 1) + ' (terlihat ' + utama().length + ' kotak pilihan: ' + utama().map(s => [...s.options].map(o => bersih(o.textContent, 14)).slice(0, 3).join('/')).join(' | ') + ').');
        };
        const dlgLS = () => [...document.querySelectorAll('.ui-dialog, [role=dialog], .modal.show')].filter(terlihat).find(d => /Ambil Data Tagihan Interkoneksi/i.test(d.textContent));
        try {
            if (!job.__lsPilih) {
                await langkah('Jenis SPP: 200 > 230 > 237', async () => {
                    const a = await pilihSelect(0, /^\s*200\b/, '200 - Tagihan Non Kontraktual');
                    const b = await pilihSelect(1, /^\s*230\b/, '230 - Non Gaji Pegawai');
                    const c = await pilihSelect(2, /^\s*237\b/, '237 - LS-BANYAK PENERIMA');
                    return a + ' > ' + b + ' > ' + c;
                });
                await langkah('Radio Interkoneksi Tagihan', async () => {
                    const e = [...document.querySelectorAll('label, span')].filter(terlihat).find(x => /^\s*Interkoneksi Tagihan\s*$/i.test(x.textContent) && !x.closest('.ui-dialog'));
                    if (!e) throw new Error('Pilihan "Interkoneksi Tagihan" tidak terlihat.');
                    const ri = e.closest('label') && e.closest('label').querySelector('input[type=radio]') || e.previousElementSibling && e.previousElementSibling.querySelector && e.previousElementSibling.querySelector('input[type=radio]') || (e.parentElement && e.parentElement.querySelector('input[type=radio]'));
                    klik(e.closest('label') || e); if (ri && !ri.checked) klik(ri);
                    await tunggu(900);
                    const cek = ri ? (ri.checked ? 'radio terpilih' : 'radio BELUM terpilih') : 'radio tidak terbaca';
                    // Setelah radio, tombol Tambah ditekan untuk membuka dialog "Ambil Data Tagihan Interkoneksi"
                    const tb = await sampai(() => [...document.querySelectorAll('button')].filter(terlihat).find(x => /^\s*\+?\s*Tambah\s*$/i.test(x.textContent) && !x.disabled && !x.closest('.ui-dialog') && !x.closest('#sk-mn')), 8000, 300);
                    if (!tb) throw new Error('Tombol Tambah tidak ditemukan/nonaktif setelah memilih Interkoneksi Tagihan (' + cek + ').');
                    klik(tb);
                    const d = await sampai(dlgLS, 8000); if (!d) throw new Error('Dialog "Ambil Data Tagihan Interkoneksi" tidak terbuka setelah menekan Tambah (' + cek + ').'); return cek + ', Tambah ditekan, dialog terbuka';
                });
                // nomor SPP berikutnya = nomor tertinggi di daftar SPP jenis ini + 1 (daftar dimuat di belakang dialog)
                await langkah('Baca nomor SPP terakhir di daftar', async () => {
                    await sampai(() => bacaBarisSpp().length > 0, 6000, 400);
                    const nomor = bacaBarisSpp().map(c => parseInt(c[0], 10)).filter(n => n > 0); job.__sppTerakhir = nomor.length ? Math.max(...nomor) : 0;
                    return nomor.length ? 'terakhir ' + job.__sppTerakhir + ' (' + nomor.length + ' baris terbaca)' : 'tidak ada baris terbaca (daftar kosong atau belum dimuat)';
                });
                await langkah('Dialog: Jenis Tagihan = E-Perjadin', async () => {
                    const d = dlgLS(); const s = [...d.querySelectorAll('select')].filter(terlihat)[0];
                    if (s) { const o = [...s.options].find(x => /E[\s-]*Perjadin/i.test(x.textContent)); if (!o) throw new Error('Pilihan E-Perjadin tidak ada.'); s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); await tunggu(900); return bersih(o.textContent, 30); }
                    const dd = d.querySelector('.ui-dropdown'); if (!dd) throw new Error('Isian Jenis Tagihan tidak ditemukan di dialog.');
                    klik(dd); const li = await sampai(() => [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li')].filter(terlihat).find(x => /E[\s-]*Perjadin/i.test(x.textContent)), 3000); if (!li) throw new Error('Pilihan E-Perjadin tidak ada.'); klik(li); await tunggu(900); return 'E-Perjadin';
                });
                await langkah('Dialog: pilih ' + job.perjadin.noDok, () => pilihDokPerjadin(job));
                job.__lsPilih = true;
            } else catat('• Dokumen E-Perjadin sudah dipilih (melanjutkan).');
            await langkah('Tunggu form SPP terbuka', async () => {
                const f = await sampai(() => { const t = [...document.querySelectorAll('textarea')].filter(terlihat).filter(x => !x.closest('.ui-dialog') && !x.disabled); return t.length ? t : null; }, 15000, 400);
                if (!f) throw new Error('Form SPP (Uraian Pembayaran) tidak terbuka setelah memilih dokumen.'); await tunggu(1200); return 'form terbuka';
            });
            const dn = String(job.perjadin.noDok).match(/\/(\d{6})\/(\d{4})/), satker = dn ? dn[1] : '', tahun = dn ? dn[2] : String(new Date().getFullYear());
            const sppNo = job.__sppTerakhir > 0 ? String(job.__sppTerakhir + 1).padStart(5, '0') + 'T' : '';
            const tgl = (() => { const d = new Date(); return String(d.getDate()).padStart(2, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear(); })();
            const uraian = String(job.uraian || '').replace('{SPP}', sppNo ? sppNo + '/' + satker + '/' + tahun : '(nomor SPP)').replace('{TGL}', tgl);
            job.__sppDiuraian = sppNo;
            await langkah('Uraian Pembayaran', async () => {
                const t = [...document.querySelectorAll('textarea')].filter(terlihat).filter(x => !x.closest('.ui-dialog') && !x.disabled && !x.readOnly)[0];
                if (!t) throw new Error('Kolom Uraian Pembayaran tidak ditemukan.');
                isiNilai(t, uraian); await tunggu(400);
                if (bersih(t.value, 500) !== bersih(uraian, 500)) throw new Error('Uraian tidak diterima utuh (berisi: ' + bersih(t.value, 80) + ').');
                return uraian;
            });
            if (job.simpanAkhir === false) { akhir = { ok: true }; catat('\n■ Selesai (simpanAkhir=false): Simpan TIDAK ditekan.'); return log.join('\n'); }
            await langkah('Simpan SPP', async () => {
                const b = [...document.querySelectorAll('button')].filter(terlihat).find(x => /^\s*Simpan\s*$/i.test(x.textContent) && !x.closest('.ui-dialog') && !x.closest('#sk-mn'));
                if (!b) throw new Error('Tombol Simpan tidak ditemukan.'); if (b.disabled) throw new Error('Tombol Simpan nonaktif (isian belum lengkap).');
                klik(b);
                const hasil = await sampai(() => { const tx = document.body.innerText; if (/Simpan Data Berhasil/i.test(tx)) return 'ok'; const g = [...document.querySelectorAll('.ui-growl-item, .ui-toast-message, .ui-messages-error, .alert-danger')].filter(terlihat).map(x => bersih(x.textContent, 160)).find(t => /gagal|tidak|error|harus|wajib/i.test(t)); if (g) return 'galat:' + g; return null; }, 25000, 400);
                if (!hasil) throw new Error('RAGU: Tidak ada pemberitahuan hasil Simpan dalam 25 dtk. Periksa SAKTI sebelum mengulang agar tidak ganda.');
                if (/^galat:/.test(hasil)) throw new Error(hasil.slice(6));
                return 'Simpan Data Berhasil';
            });
            await langkah('Baca nomor SPP yang tersimpan', async () => {
                // Daftar bisa belum menyegarkan diri: tunggu sampai ada nomor LEBIH BESAR dari nomor terakhir sebelum simpan,
                // supaya SPP lama bernilai sama (mis. ST lain Rp7.360.000) tidak terambil.
                const batas = job.__sppTerakhir || 0;
                const baru = () => bacaBarisSpp().map(c => c[0].toUpperCase()).filter(n => parseInt(n, 10) > batas).sort();
                await sampai(() => document.body.innerText.includes('Jenis SPP') && (batas > 0 ? baru().length > 0 : bacaBarisSpp().length > 0), 20000, 500);
                const kandidat = baru();
                let nomor = kandidat.length ? kandidat.pop() : '';
                if (!nomor && batas === 0) { const rows = bacaBarisSpp().filter(c => c.some(x => angka(x) === Math.round(Number(job.perjadin.total)))); nomor = rows.map(c => c[0].toUpperCase()).sort().pop() || ''; }
                if (!nomor) return 'tidak terbaca di daftar (SPP tetap tersimpan; ' + bacaBarisSpp().length + ' baris terbaca, nomor terakhir sebelum simpan ' + batas + ')';
                akhir.nomorSpp = nomor; return nomor;
            });
            // Tahap 2: pilih SPP yang baru tersimpan, Ubah, perbaiki nomor di Uraian, Simpan lagi.
            try {
            await langkah('Ubah SPP: pilih baris SPP', async () => {
                const baris = [...document.querySelectorAll('tbody tr')].filter(terlihat).filter(tr => !tr.closest('.ui-dialog')).filter(tr => [...tr.cells].some(td => /^\d{3,}\s*[A-Z]$/i.test(bersih(td.textContent, 40))));
                if (!baris.length) throw new Error('Daftar SPP tidak terbaca untuk tahap ubah uraian. SPP sudah tersimpan; ubah uraiannya manual.');
                const sebut = (tr) => bersih((tr.cells[0] || {}).textContent, 20);
                const target = (akhir && akhir.nomorSpp && baris.find(tr => sebut(tr).replace(/\s/g, '').toUpperCase() === akhir.nomorSpp)) || baris[0];
                klik(target.cells[0] || target); await tunggu(700);
                return 'dipilih ' + sebut(target) + ' (dari ' + baris.length + ' baris' + (target === baris[0] ? ', paling atas' : '') + ')';
            });
            await langkah('Ubah SPP: tekan Ubah', async () => {
                const b = await sampai(() => [...document.querySelectorAll('button')].filter(terlihat).find(x => /^\s*Ubah\s*$/i.test(x.textContent) && !x.disabled && !x.closest('.ui-dialog') && !x.closest('#sk-mn')), 6000, 300);
                if (!b) throw new Error('Tombol Ubah tidak aktif setelah memilih baris SPP.');
                klik(b);
                const f = await sampai(() => { const t = [...document.querySelectorAll('textarea')].filter(terlihat).filter(x => !x.closest('.ui-dialog') && !x.disabled); return t.length ? t : null; }, 15000, 400);
                if (!f) throw new Error('Form ubah SPP tidak terbuka.'); await tunggu(1200); return 'form ubah terbuka';
            });
            await langkah('Ubah SPP: perbaiki Uraian dan Simpan', async () => {
                const resume = [...document.querySelectorAll('input')].filter(terlihat).map(i => bersih(i.value, 20).replace(/\s/g, '').toUpperCase()).find(v => /^\d{3,}[A-Z]$/.test(v)) || (akhir && akhir.nomorSpp) || '';
                if (!resume) throw new Error('Nomor SPP (No. Resume Tagihan) tidak terbaca di form ubah.');
                akhir.nomorSpp = resume;
                const t = [...document.querySelectorAll('textarea')].filter(terlihat).filter(x => !x.closest('.ui-dialog') && !x.disabled && !x.readOnly)[0];
                if (!t) throw new Error('Kolom Uraian Pembayaran tidak ditemukan di form ubah.');
                const baru = String(job.uraian || '').replace('{SPP}', resume + '/' + satker + '/' + tahun).replace('{TGL}', tgl);
                if (bersih(t.value, 500) === bersih(baru, 500)) {
                    const kel = [...document.querySelectorAll('button')].filter(terlihat).find(x => /^\s*Keluar\s*$/i.test(x.textContent) && !x.closest('.ui-dialog'));
                    if (kel) { klik(kel); await tunggu(800); }
                    return 'uraian sudah memuat nomor ' + resume + ' (tidak disimpan ulang)';
                }
                isiNilai(t, baru); await tunggu(400);
                if (bersih(t.value, 500) !== bersih(baru, 500)) throw new Error('Uraian baru tidak diterima utuh.');
                const b = [...document.querySelectorAll('button')].filter(terlihat).find(x => /^\s*Simpan\s*$/i.test(x.textContent) && !x.closest('.ui-dialog') && !x.closest('#sk-mn'));
                if (!b || b.disabled) throw new Error('Tombol Simpan tidak tersedia di form ubah.');
                klik(b);
                const hasil = await sampai(() => { const tx = document.body.innerText; if (/Simpan Data Berhasil|Ubah Data Berhasil|Data Berhasil/i.test(tx)) return 'ok'; const g = [...document.querySelectorAll('.ui-growl-item, .ui-toast-message, .ui-messages-error, .alert-danger')].filter(terlihat).map(x => bersih(x.textContent, 160)).find(z => /gagal|tidak|error|harus|wajib/i.test(z)); return g ? 'galat:' + g : null; }, 25000, 400);
                if (!hasil) throw new Error('RAGU: Tidak ada pemberitahuan hasil Simpan (ubah uraian). Periksa SAKTI.');
                if (/^galat:/.test(hasil)) throw new Error(hasil.slice(6));
                return 'uraian diperbarui dengan nomor ' + resume;
            });
            } catch (e2) { catat('⚠ Tahap ubah uraian tidak selesai: ' + e2.message + ' (SPP sudah tersimpan; uraian bisa diperbaiki manual).'); }
            const nomorFinal = (akhir && akhir.nomorSpp) || '';
            akhir = { ok: true, nomor: nomorFinal || sppNo, spby: nomorFinal ? 'SPM-' + String(parseInt(nomorFinal, 10)).padStart(4, '0') : (sppNo ? 'SPM-' + String(parseInt(sppNo, 10)).padStart(4, '0') : ''), nomorUraian: sppNo };
            catat('\n■ Selesai (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). SPP LS perjalanan dinas tersimpan di SAKTI' + (nomorFinal && sppNo && nomorFinal !== sppNo ? ' — PERHATIAN: uraian memuat ' + sppNo + ' tetapi nomor SPP di SAKTI ' + nomorFinal : '') + '.');
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }

    // Aktifitas, KRO, Lokasi, lalu Detail Akun Belanja > Akun > Pendetailan > Detail COA > Nilai (detail pertama). Dipakai alur biasa dan perjalanan dinas.
    async function isiAktifitasDetail(job, langkah, lewatBilaTerkunci) {
            const sk = (nama, f) => lewatBilaTerkunci ? langkah(nama, f).catch(e => { if (/terkunci/.test(e.message)) { catat('  (dilewati: terkunci, dianggap sudah terisi dari dokumen)'); return null; } throw e; }) : langkah(nama, f);
            await sk('Aktifitas = ' + job.aktifitas, () => pilihDropdown(/Aktifitas/i, new RegExp(job.aktifitas), document));
            await sk('KRO = ' + job.kro, () => pilihDropdown(/^KRO$/i, new RegExp(job.kro), document));
            await sk('Lokasi = ' + job.lokasi, () => pilihDropdown(/^Lokasi$/i, new RegExp(job.lokasi.replace(/\./g, '\\.')), document));
            await langkah('Detail Akun Belanja > Tambah', async () => {
                const dlg0 = document;
                const semua = [...dlg0.querySelectorAll('button')].filter(terlihat).filter(b => bersih(b.textContent, 20) === 'Tambah');
                if (!semua.length) throw new Error('Tombol Tambah tidak ditemukan.');
                klik(semua[0]);                         // Tambah pertama = Detail Akun Belanja
                const d = await sampai(() => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(x => /Akun Belanja/i.test(x.textContent)), 5000);
                if (!d) throw new Error('Dialog Input/Ubah Akun Belanja tidak muncul.'); return 'dialog terbuka';
            });
            await langkah('Akun = ' + job.akun, () => pilihDropdown(/^Akun/i, new RegExp('^\\s*' + job.akun), akar()));
            // Jumlah di dialog Akun terisi sendiri setelah Pendetailan; nilai diketik di kolom "Nilai" dialog Pendetailan COA.
            const dialogDengan = (re) => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => re.test(d.textContent));
            await langkah('Pendetailan: buka dialog Pendetailan COA', async () => {
                if (dialogDengan(/Pendetailan COA/i)) return 'sudah terbuka (dipakai)';
                await tekanTombol('Pendetailan');
                const d = await sampai(() => dialogDengan(/Pendetailan COA/i), 6000);
                if (!d) throw new Error('Dialog Pendetailan COA tidak muncul.'); return 'dialog terbuka';
            });
            await langkah('Detail COA: pilih baris' + (job.itemUraian ? ' (kata kunci: ' + job.itemUraian + ')' : ' (otomatis dari nama detail POK / uraian)'), () => pilihDetailCOA(job));
            await langkah('Nilai = ' + job.jumlah, () => isiNilaiDetail(job));
    }

    // ===== Detail Akun Potongan (pajak): Tambah > Akun > Jenis Setoran > Jumlah > Simpan, per pajak. job.potongan = [{akun, setoran, jumlah}] =====
    async function isiPotongan(job, langkah) {
        const daftar = (job.potongan || []).filter(x => x && x.akun && Number(x.jumlah) > 0);
        if (!daftar.length || job.__potonganSelesai) return;
        const kemajuan = job.__potProg = job.__potProg || { n: 0 };
        const totalPot = () => { const f = temukan(/Jumlah Total Potongan/i, 'teks', document); return f ? angka(f.inp.value) : ''; };
        for (; kemajuan.n < daftar.length; kemajuan.n++) {
            const x = daftar[kemajuan.n], tag = ' [' + (kemajuan.n + 1) + '/' + daftar.length + '] ' + x.akun + (x.setoran ? ' - ' + x.setoran : '');
            await langkah('Potongan: Tambah' + tag, async () => {
                const teks = kumpulTeks(document);
                const h = teks.filter(c => /^Detail Akun Potongan$/i.test(c.t)).sort((p, q) => p.y1 - q.y1)[0];
                const tb = [...document.querySelectorAll('button')].filter(terlihat).filter(b => !b.closest('.ui-dialog') && bersih(b.textContent, 20) === 'Tambah' && (!h || b.getBoundingClientRect().top > h.y1 - 4))
                    .sort((p, q) => p.getBoundingClientRect().top - q.getBoundingClientRect().top)[0];
                if (!tb) throw new Error('Tombol Tambah di Detail Akun Potongan tidak ditemukan.');
                klik(tb);
                const d = await sampai(() => dialogDengan(/Input\/Ubah Akun Potongan/i), 5000);
                if (!d) throw new Error('Dialog Input/Ubah Akun Potongan tidak muncul.'); return 'dialog terbuka';
            });
            await langkah('Potongan: Akun = ' + x.akun, () => pilihDropdown(/^Akun/i, new RegExp('^\\s*' + x.akun), akar()));
            if (x.setoran) await langkah('Potongan: Jenis Setoran = ' + x.setoran, () => pilihDropdown(/Jenis Setoran/i, new RegExp('^\\s*' + x.setoran + '\\s*$'), akar()));
            await langkah('Potongan: Jumlah = ' + x.jumlah, async () => {
                const d = dialogDengan(/Input\/Ubah Akun Potongan/i); if (!d) throw new Error('Dialog potongan tertutup.');
                const f = temukan(/^Jumlah/i, 'teks', d); if (!f) throw new Error('Isian Jumlah di dialog potongan tidak ditemukan.');
                if (f.inp.disabled || f.inp.readOnly) throw new Error('Isian Jumlah potongan terkunci.');
                await ketikAngka(f.inp, String(Math.round(x.jumlah))); await tunggu(300);
                if (f.inp.value.replace(/\D/g, '') !== String(Math.round(x.jumlah))) throw new Error('Jumlah potongan tidak diterima (berisi: ' + f.inp.value + ').');
                return f.inp.value;
            });
            await langkah('Potongan: Simpan', async () => {
                const d = dialogDengan(/Input\/Ubah Akun Potongan/i); const b = d && simpanDi(d);
                if (!b) throw new Error('Tombol Simpan di dialog potongan tidak ditemukan/nonaktif.');
                klik(b);
                const tutup = await sampai(() => !dialogDengan(/Input\/Ubah Akun Potongan/i), 6000);
                if (!tutup) { const pe = [...document.querySelectorAll('.ui-dialog')].filter(terlihat).map(z => bersih(z.textContent, 120)).filter(z => /Peringatan/i.test(z)); if (pe.length) { const ok = [...document.querySelectorAll('.ui-dialog button')].filter(terlihat).find(b => /^\s*Oke\s*$/i.test(b.textContent)); if (ok) klik(ok); throw new Error('SAKTI memberi peringatan: ' + pe.join(' | ')); } const msg = [...document.querySelectorAll('.ui-growl-message, .ui-toast-message, .ui-messages, [class*="toast"]')].filter(terlihat).map(z => bersih(z.textContent, 100)).filter(Boolean); throw new Error('Dialog potongan tidak tertutup setelah Simpan' + (msg.length ? ' (pesan SAKTI: ' + msg.join(' | ') + ')' : '') + '.'); }
                await tunggu(1200); return 'tersimpan';
            });
        }
        await langkah('Periksa Jumlah Total Potongan', async () => {
            const harus = daftar.reduce((a, x) => a + Math.round(x.jumlah), 0), ada = Number(totalPot() || 0);
            if (ada !== harus) throw new Error('Jumlah Total Potongan SAKTI (' + (totalPot() || '0') + ') tidak sama dengan SiMAB (' + harus + '). Berhenti; periksa tabel potongan.');
            return 'Rp ' + ada;
        });
        job.__potonganSelesai = true;
    }

    // ===== Akun dengan BAST (mis. 521811): centang "Ada BAST", pilih baris di Lampiran BAST; akun, detail, sumber dana, dll. terisi otomatis =====
    function cbAdaBast() {
        let terbaik = null;
        for (const cb of document.querySelectorAll('p-checkbox')) {
            if (!terlihat(cb) || cb.closest('.ui-dialog')) continue;
            let el = cb, tingkat = 0;
            while (el && tingkat < 5) { el = el.parentElement; tingkat++; if (el && /Ada\s*BAST/i.test(el.textContent) && el.textContent.length < 260) { if (!terbaik || tingkat < terbaik.t) terbaik = { cb, t: tingkat }; break; } }
        }
        return terbaik && terbaik.cb;
    }
    const cbAktif = (cb) => { const i = cb.querySelector('input'); const bx = cb.querySelector('.ui-chkbox-box'); return !!((i && i.checked) || (bx && /ui-state-active/.test(bx.className))); };
    function barisBast(job) {
        const teks = kumpulTeks(document);
        const lamp = teks.find(c => /^Lampiran\s*BAST$/i.test(c.t));
        if (!lamp) return null;
        const pot = teks.filter(c => /^Detail Akun Potongan$/i.test(c.t) && c.y1 > lamp.y1).sort((p, q) => p.y1 - q.y1)[0];
        const batasBawah = pot ? pot.y1 : Infinity;
        return [...document.querySelectorAll('tbody tr')].filter(terlihat).filter(tr => !tr.closest('.ui-dialog') && !tr.closest('.ui-paginator')).filter(tr => { const y = tr.getBoundingClientRect().top; return y > lamp.y1 && y < batasBawah; })
            .map(tr => ({ tr, c: [...tr.cells].map(td => bersih(td.textContent, 80)) })).filter(o => o.c.join('').length > 0 && !/data kosong|tidak ada data/i.test(o.c.join(' ')));
    }
    async function pilihBast(job, langkah) {
        const jmlTotal = () => { const f = temukan(/Jumlah Total Belanja/i, 'teks', document); return f ? angka(f.inp.value) : ''; };
        if (!job.__bastPilih) {
            await langkah('Centang "Ada BAST"', async () => {
                const cb = await sampai(cbAdaBast, 4000); if (!cb) throw new Error('Kotak centang "Ada BAST" tidak ditemukan.');
                if (cbAktif(cb)) return 'sudah tercentang';
                klik(cb.querySelector('.ui-chkbox-box') || cb);
                const ok = await sampai(() => cbAktif(cb), 3000); if (!ok) throw new Error('Kotak "Ada BAST" tidak berubah menjadi tercentang.');
                await tunggu(2500); return 'tercentang';
            });
            await langkah('Lampiran BAST: pilih baris (akun ' + job.akun + ', jumlah ' + job.jumlahTotal + ')', async () => {
                const ada = await sampai(() => { const b = barisBast(job); return b && b.length ? b : null; }, 15000, 400);
                if (!ada) { job.__bastPilih = true; throw new Error('RAGU: Daftar Lampiran BAST kosong. BAST untuk penyedia ini belum ada/belum didetilkan di SAKTI. Periksa dulu, atau pilih sendiri barisnya lalu Lanjutkan.'); }
                await tunggu(600);
                const b = barisBast(job); b.forEach((o, i) => catat('   - BAST ' + (i + 1) + ': ' + o.c.join(' | ')));
                const sama = b.filter(o => o.c.join(' ').includes(job.akun) && o.c.some(x => angka(x) === String(job.jumlahTotal)));
                if (sama.length !== 1) { job.__bastPilih = true; throw new Error('RAGU: ' + (sama.length ? sama.length + ' baris BAST cocok' : 'Tidak ada baris BAST yang cocok') + ' dengan akun ' + job.akun + ' dan jumlah ' + job.jumlahTotal + '. Pilih sendiri baris yang benar di Lampiran BAST, lalu klik Lanjutkan.'); }
                const o = sama[0], kotak = o.tr.querySelector('.ui-chkbox-box') || o.tr.cells[0];
                klik(kotak);
                const dipilih = await sampai(() => /ui-state-highlight|ui-state-active/.test(o.tr.className) || !!o.tr.querySelector('.ui-chkbox-box.ui-state-active'), 3000);
                if (!dipilih) { klik(o.tr.cells[Math.min(1, o.tr.cells.length - 1)]); await tunggu(800); }
                job.__bastPilih = true; return 'dipilih: ' + (o.c.find(x => x) || '?');
            });
        } else catat('• Baris BAST sudah dipilih (melanjutkan).');
        await langkah('Tunggu Detail Akun Belanja terisi', async () => {
            const ok = await sampai(() => { const t = jmlTotal(); return t && /[1-9]/.test(t); }, 15000, 400);
            if (!ok) throw new Error('Jumlah Total Belanja tetap 0 setelah memilih BAST. Periksa baris BAST yang terpilih.');
            if (job.jumlahTotal && jmlTotal() !== String(job.jumlahTotal)) throw new Error('Jumlah Total Belanja SAKTI (' + jmlTotal() + ') berbeda dari SiMAB (' + job.jumlahTotal + '). Berhenti; periksa BAST.');
            await tunggu(800);
            const d = snapshotForm(document); d.forEach(catat);
            return 'Jumlah Total Belanja ' + jmlTotal();
        });
    }


    async function jalankan(job) {
        log = []; akhir = { ok: false, pesan: 'belum selesai' }; const mulai = Date.now();
        try { catat('Versi ekstensi: ' + chrome.runtime.getManifest().version + ' | nama WP: "' + (job.namaWP || '') + '" | NPWP: "' + (job.npwp || '') + '"'); } catch (e) { }
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            if (!/Mencatat Perintah Bayar/i.test(document.title) && !document.body.innerText.includes('Detail Perintah Bayar')) throw new Error('Buka dulu menu Pembayaran > RUH Pembayaran > Mencatat Perintah Bayar.');
            await langkah('Klik Rekam', async () => {
                const b = tombolCari('Rekam', document); if (!b) throw new Error('Tombol Rekam tidak ada.');
                if (b.disabled) return 'sudah dalam mode rekam (tombol Rekam nonaktif)';
                klik(b);
                const t = await sampai(() => { const f = temukan(/Tanggal Perintah Bayar/i, 'kalender', document); return f && !f.inp.disabled ? f : null; }, 6000);
                if (!t) throw new Error('Form tidak terbuka setelah Rekam.'); return 'form terbuka';
            });
            await langkah('Tanggal Perintah Bayar = ' + tglSakti(job.tanggal), async () => { const f = await isiTeks(/Tanggal Perintah Bayar/i, tglSakti(job.tanggal), 'kalender', document); return f.inp.value; });
            await langkah('Jenis = ' + job.jenis, async () => { await pilihRadio('rbJenisPerintahBayar', new RegExp('^' + job.jenis + '$', 'i')); return 'terpilih'; });
            if (job.interkoneksi) catat('• Interkoneksi (akun 524) dilewati di Tahap A.');
            if (job.bast) catat('• Akun BAST: Sumber Dana, KPPN, Cara Penarikan, No. Register, Program, Aktifitas, KRO, Lokasi terisi otomatis setelah "Ada BAST" dicentang.');
            else {
            await langkah('Sumber Dana = ' + job.sumberDana, () => pilihDropdown(/Sumber Dana/i, new RegExp('^\\s*' + (/^PNBP$/i.test(job.sumberDana) ? '(?:PNBP|PNP)' : job.sumberDana) + '\\b', 'i'), document));   // di SAKTI PNBP berlabel "PNP"
            await tunggu(800);
            // Form yang dibuka ulang (detil ke-2 dst) kadang sudah berisi Sumber Dana yang sama sehingga tidak dipilih ulang,
            // dan KPPN/No. Register tidak muncul. Kalau begitu: pilih sementara sumber dana lain, lalu kembali ke yang dimaksud.
            await langkah('Pastikan KPPN / No. Register muncul', async () => {
                const ada = await sampai(() => temukan(/No\. ?Register/i, 'dropdown', document), 2500);
                if (ada) return 'sudah muncul';
                const target = new RegExp('^\\s*' + (/^PNBP$/i.test(job.sumberDana) ? '(?:PNBP|PNP)' : job.sumberDana) + '\\b', 'i');
                const lain = /^PNBP$/i.test(job.sumberDana) ? /^\s*RM\b/i : /^\s*(?:PNBP|PNP)\b/i;
                catat('  belum muncul; Sumber Dana dipilih ulang lewat pilihan lain');
                try { await pilihDropdown(/Sumber Dana/i, lain, document); } catch (e) { catat('  pilihan sementara gagal: ' + e.message); }
                await tunggu(1000);
                await pilihDropdown(/Sumber Dana/i, target, document);
                await tunggu(1200);
                const ok = await sampai(() => temukan(/No\. ?Register/i, 'dropdown', document), 4000);
                return ok ? 'muncul setelah dipilih ulang' : 'masih belum muncul (lanjut, langkah berikut akan memberi tahu)';
            });
            await langkah('Periksa KPPN / Cara Penarikan / No. Register terisi', async () => {
                const dr = [/KPPN/i, /Cara Penarikan/i, /No\. ?Register/i].map(re => { const f = temukan(re, 'dropdown', document); return f ? bersih(f.el.textContent, 40) : '(tidak ditemukan)'; });
                return dr.join(' | ');
            });
            await langkah('No. Register = ' + (job.noRegister || '00000001'), async () => {
                const tampil = await pilihDropdown(/No\. ?Register/i, new RegExp(String(job.noRegister || '00000001')), document);
                await tunggu(800); return tampil;
            });
            await langkah('Program = ' + job.program, () => pilihDropdown(/^Program$/i, new RegExp(job.program.replace(/\./g, '\\.'), 'i'), document));
            }
            await langkah('NPWP: buka pencarian Wajib Pajak', async () => {
                const dlgAda = [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => /Wajib Pajak/i.test(d.textContent));
                if (dlgAda) return 'popup sudah terbuka (dipakai)';
                const f = temukan(/^NPWP$/i, 'teks', document); if (!f) throw new Error('Isian NPWP tidak ditemukan.');
                if (f.inp.value.trim()) { catat('  NPWP sudah terisi: ' + f.inp.value.trim()); job.__npwpSelesai = true; return 'sudah terisi, popup dilewati'; }
                const r = f.inp.getBoundingClientRect();
                const b = [...document.querySelectorAll('button')].filter(terlihat).map(x => ({ x, r: x.getBoundingClientRect() }))
                    .filter(o => o.r.left >= r.right - 6 && Math.abs((o.r.top + o.r.height / 2) - (r.top + r.height / 2)) < 20).sort((p, q) => p.r.left - q.r.left)[0];
                if (!b) throw new Error('Tombol cari di sebelah NPWP tidak ditemukan.');
                klik(b.x);
                const dlg = await sampai(() => [...document.querySelectorAll('.ui-dialog')].filter(terlihat).find(d => /Wajib Pajak/i.test(d.textContent)), 5000);
                if (!dlg) throw new Error('Popup Data Wajib Pajak tidak muncul.'); return 'popup terbuka';
            });
            await langkah('Cari Wajib Pajak: ' + (job.npwp || job.namaWP), async () => {
                if (job.__npwpSelesai) return 'dilewati (NPWP sudah terisi)';
                const dlg = akar();
                const sorot = [...dlg.querySelectorAll('tbody tr')].filter(terlihat).find(t => /highlight|selected/i.test(t.className));
                if (sorot) { catat('  memakai baris yang sudah Anda pilih: ' + [...sorot.cells].slice(0, 3).map(t => bersih(t.textContent, 40)).join(' | ')); await tekanTombol('Pilih', dlg); await tunggu(800); return 'dipilih (dari sorotan Anda)'; }
                if (job.npwp) await isiTeks(/^NPWP$/i, job.npwp, 'teks', dlg); else await isiTeks(/Nama Wajib Pajak/i, job.namaWP, 'teks', dlg);
                const ikon = [...dlg.querySelectorAll('button')].filter(terlihat).find(b => /search|cari/i.test(b.innerHTML) || /search/i.test(b.className));
                if (ikon) klik(ikon); else { const f = temukan(/Nama Wajib Pajak|^NPWP$/i, 'teks', dlg); f.inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true })); }
                await tunggu(1500);
                const bacaWP = () => [...dlg.querySelectorAll('tbody tr')].filter(terlihat).map(tr => ({ tr, c: [...tr.cells].map(td => bersih(td.textContent, 70)) })).filter(o => o.c.join('').length > 0 && !/data kosong/i.test(o.c.join(' ')));
                const nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                // tunggu hasil pencarian benar-benar tampil (daftar awal berisi WP lain)
                await sampai(() => bacaWP().some(o => job.npwp ? String(o.c[0]).replace(/\D/g, '') === String(job.npwp).replace(/\D/g, '') : nrm(o.c[2]).includes(nrm(job.namaWP))), 8000, 400);
                const trs = bacaWP();
                catat('  hasil: ' + trs.length + ' baris' + trs.slice(0, 6).map(o => '\n   - ' + o.c.join(' | ')).join(''));
                const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                let calon = trs;
                if (job.npwp) calon = trs.filter(o => String(o.c[0]).replace(/\D/g, '') === String(job.npwp).replace(/\D/g, ''));
                else {
                    const n = norm(job.namaWP), persis = trs.filter(o => norm(o.c[2]) === n);
                    calon = persis.length ? persis : trs.filter(o => norm(o.c[2]).includes(n));
                }
                if (!calon.length && !job.npwp) { try { await tutupDialogTersisa(); } catch (e) { catat('  (popup tidak bisa ditutup: ' + e.message + ')'); } throw new Error('WP_TIDAK_ADA: Wajib Pajak "' + job.namaWP + '" belum terdaftar di SAKTI.'); }
                // Satu WP bisa punya banyak baris (No WP/WB per tahun) dengan NPWP sama: pakai yang paling atas.
                if (calon.length > 1 && new Set(calon.map(o => String(o.c[0]).replace(/\D/g, '') + '|' + norm(o.c[2]))).size === 1) { catat('  ' + calon.length + ' baris kembar (NPWP dan nama sama); dipakai yang paling atas: ' + calon[0].c.slice(0, 3).join(' | ')); calon = [calon[0]]; }
                if (calon.length !== 1) throw new Error(calon.length ? calon.length + ' Wajib Pajak masih cocok. Isi nama selengkapnya atau NPWP persis di panel uji, lalu jalankan ulang.' : 'Tidak ada Wajib Pajak yang cocok persis. Periksa nama/NPWP di panel uji.');
                catat('  dipilih: ' + calon[0].c.slice(0, 3).join(' | '));
                klik(calon[0].tr.cells[0]); await tunggu(300);
                await tekanTombol('Pilih', dlg); await tunggu(800); return 'dipilih';
            });
            const stepUraian = () => langkah('Uraian', async () => {
                // Uraian form rekam = satu-satunya textarea di atas judul "Cari Perintah Bayar" (lebih andal daripada label berdasar posisi)
                const h = kumpulTeks(document).find(c => /^Cari Perintah Bayar$/i.test(c.t)), batas = h ? h.y1 : Infinity;
                const tas = [...document.querySelectorAll('textarea')].filter(x => terlihat(x) && !x.closest('.ui-dialog') && x.getBoundingClientRect().top < batas - 2);
                const teksH = kumpulTeks(document), bisa = x => !x.disabled && !x.readOnly;
                let f = null;
                const urai = tas.find(x => /^Uraian/i.test(bersih(labelGeo(x, teksH) || '', 30)));
                if (urai) f = { inp: urai, label: 'Uraian' };
                else if (tas.filter(bisa).length === 1) f = { inp: tas.filter(bisa)[0], label: 'Uraian' };
                if (!f) f = await sampai(() => temukan(/^Uraian$/i, 'teks', document), 3000);
                if (!f) throw new Error('Isian Uraian di form rekam tidak ditemukan (textarea terlihat: ' + tas.length + ').');
                if (f.inp.disabled || f.inp.readOnly) throw new Error('Isian Uraian terkunci. Textarea terlihat: ' + tas.map(x => bersih(labelGeo(x, teksH) || '?', 20) + (bisa(x) ? '' : '[terkunci]') + '="' + bersih(x.value, 20) + '"').join(' | '));
                isiNilai(f.inp, job.uraian); await tunggu(400);
                if (bersih(f.inp.value, 400) !== bersih(job.uraian, 400)) throw new Error('Uraian tidak diterima utuh (berisi: ' + bersih(f.inp.value, 80) + ').');
                return 'terisi';
            });
            if (!job.bast) await stepUraian();
            if (job.bast) {
                await pilihBast(job, langkah);
                await stepUraian();
                if (job.__jumlahAkunAneh) await langkah('Periksa Jumlah Total Belanja setelah Simpan akun', async () => {
                await sampai(() => { const t = jmlTotal(); return t && /[1-9]/.test(t); }, 10000, 400);
                const t = jmlTotal();
                if (job.jumlahTotal && t !== String(job.jumlahTotal)) throw new Error('Jumlah Total Belanja SAKTI (' + t + ') tidak sama dengan SiMAB (' + job.jumlahTotal + ') setelah akun disimpan. Berhenti SEBELUM Simpan form utama; periksa tabel detail akun di SAKTI.');
                return 'Jumlah Total Belanja ' + t + ' = SiMAB';
            });
            await isiPotongan(job, langkah);
                akhir = { ok: true }; catat('\n■ Form BAST terisi (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). Berikutnya Simpan form utama.');
                return log.join('\n');
            }
            await isiAktifitasDetail(job, langkah, false);
            catat('\n■ Berhenti di Nilai (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). Klik Lanjutkan (resume) untuk Simpan detail & akun, atau Batal untuk membuang.');
            akhir = { ok: true };
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }

    // Lanjutkan (resume): dipakai setelah detail COA dipilih (otomatis atau manual). Menyimpan detail & akun, TIDAK menyimpan form utama.
    async function lanjutkan(job) {
        self.__skHasil = null; log = []; akhir = { ok: false, pesan: 'belum selesai' }; const mulai = Date.now();
        try { catat('LANJUTKAN (resume) - versi ' + chrome.runtime.getManifest().version); } catch (e) { }
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            // Satu SPBy bisa memuat beberapa detail (satu akun): ulangi Tambah > pilih detail > Nilai > Simpan detail untuk tiap detail.
            const dets = (job.details && job.details.length) ? job.details : null;
            const jmlDetail = dets ? dets.length : 1;
            const kemajuan = job.__prog = job.__prog || { d: 0 };
            for (; kemajuan.d < jmlDetail; kemajuan.d++) {
                const n = kemajuan.d, dj = dets ? Object.assign({}, job, dets[n]) : job, tag = jmlDetail > 1 ? ' [detail ' + (n + 1) + ' dari ' + jmlDetail + ']' : '';
                if (jmlDetail > 1 && job.__lapor) job.__lapor('Mengisi detail ' + (n + 1) + ' dari ' + jmlDetail + '...');
                if (n > 0) {
                    await langkah('Detail ' + (n + 1) + ': Tambah, pilih detail, isi Nilai' + tag, async () => {
                        const dp0 = dialogDengan(/Pendetailan COA/i); if (!dp0) throw new Error('Dialog Pendetailan COA tidak terbuka untuk detail berikutnya.');
                        if (kemajuan.tambah !== n && !dialogDengan(/Cari Detail COA/i)) {
                            const tb = [...dp0.querySelectorAll('button')].filter(terlihat).find(b => /^\s*Tambah\s*$/i.test(b.textContent) && !b.disabled);
                            if (tb) { klik(tb); await tunggu(900); catat('  Tambah ditekan (baris detail baru)'); } else catat('  tombol Tambah tidak aktif; dianggap baris baru sudah siap');
                            kemajuan.tambah = n;
                        }
                        dj.__paksaPilih = true; dj.__hindari = (kemajuan.items || []).filter(Boolean);   // Kode COA bisa sama antar-detail: pilihan selalu lewat popup
                        await pilihDetailCOA(dj);
                        if (dj.__item && dj.__hindari.includes(dj.__item)) throw new Error('Detail "' + dj.__item + '" sudah dipakai di detail sebelumnya dalam SPBy ini. Berhenti agar tidak ganda.');
                        (kemajuan.items = kemajuan.items || [])[n] = dj.__item || '';
                        return await isiNilaiDetail(dj);
                    });
                }
                await langkah('Popup Cari Detail COA' + tag, async () => {
                    const cari = dialogDengan(/Cari Detail COA/i);
                    if (!cari) return 'tidak terbuka (dilewati)';
                    const sorot = [...cari.querySelectorAll('tbody tr')].filter(terlihat).find(t => /highlight|selected/i.test(t.className));
                    if (!sorot) throw new Error('Popup terbuka tetapi belum ada baris yang disorot. Pilih baris dulu.');
                    await tekanTombol('Ok', cari); await tunggu(1000); return 'Ok ditekan pada baris sorotan';
                });
                let dp = dialogDengan(/Pendetailan COA/i);
                if (!dp && n > 0) throw new Error('Dialog Pendetailan COA tertutup sebelum detail ke-' + (n + 1) + ' tersimpan.');
                if (dp) {
                    await langkah('Periksa Detail COA & Nilai' + tag, async () => {
                        const kd = temukan(/^Kode COA/i, 'teks', dp), nl = temukan(/^Nilai\s*:?$/i, 'teks', dp);
                        if (!kd || !kd.inp.value.trim()) throw new Error('Kode COA di Detail COA masih kosong. Pilih detailnya dulu.');
                        if (!nl) throw new Error('Isian Nilai tidak ditemukan.');
                        if (!nl.inp.value.replace(/\D/g, '') || nl.inp.value.replace(/\D/g, '') === '0') {
                            if (nl.inp.disabled || nl.inp.readOnly) throw new Error('Nilai kosong dan terkunci.');
                            isiNilai(nl.inp, String(dj.jumlah)); await tunggu(400);
                        }
                        if (n === 0 && job.__item) (kemajuan.items = kemajuan.items || [])[0] = job.__item;
                        return 'Kode COA ' + bersih(kd.inp.value, 50) + ' | Nilai ' + nl.inp.value;
                    });
                    await langkah('Simpan detail (di dialog Pendetailan COA)' + tag, async () => {
                        const b = simpanDi(dp); if (!b) throw new Error('Tombol Simpan di dialog Pendetailan tidak ditemukan/nonaktif.');
                        klik(b); await tunggu(2000);
                        const msg = [...document.querySelectorAll('.ui-growl-message, .ui-toast-message, .ui-messages, .ui-message, [class*="toast"]')].filter(terlihat).map(x => bersih(x.textContent, 100)).filter(Boolean);
                        if (msg.length) catat('  pesan SAKTI: ' + msg.join(' | '));
                        return dialogDengan(/Pendetailan COA/i) ? 'dialog Pendetailan masih terbuka' : 'dialog Pendetailan tertutup';
                    });
                    dp = dialogDengan(/Pendetailan COA/i);
                    if (dp) {
                        const baris = [...dp.querySelectorAll('tbody tr')].filter(terlihat).map(t => bersih(t.textContent, 110)).filter(t => t && !/data kosong/i.test(t));
                        catat('  isi tabel Pendetailan: ' + (baris.length ? baris.join(' // ') : '(kosong)'));
                        if (!baris.length) throw new Error('Tabel Pendetailan masih kosong setelah Simpan. Berhenti; kirim tangkapan layar.');
                        if (baris.length < n + 1) throw new Error('Tabel Pendetailan hanya berisi ' + baris.length + ' baris, seharusnya minimal ' + (n + 1) + '. Berhenti agar tidak ada detail yang terlewat.');
                    } else if (n < jmlDetail - 1) throw new Error('Dialog Pendetailan tertutup sendiri setelah Simpan detail ke-' + (n + 1) + '; detail berikutnya tidak bisa ditambahkan otomatis.');
                } else if (n < jmlDetail - 1) throw new Error('Dialog Pendetailan COA tidak terbuka.');
            }
            {
                const dp = dialogDengan(/Pendetailan COA/i);
                if (dp) await langkah('Tutup dialog Pendetailan', async () => {
                    { const m = bersih(dp.textContent, 3000).match(/Jumlah\s*:\s*([\d.,]+)/i); catat('  Jumlah di bawah tabel Pendetailan: ' + (m ? m[1] : '?') + ' (SiMAB: ' + job.jumlahTotal + ')'); }
                    const x = [...dp.querySelectorAll('button')].filter(terlihat).find(b => /^\s*Keluar\s*$/i.test(b.textContent));
                    if (!x) throw new Error('Tombol Keluar di dialog Pendetailan tidak ditemukan.');
                    klik(x); await tunggu(1000); return 'ditutup';
                });
            }
            await langkah('Simpan akun (dialog Input/Ubah Akun Belanja)', async () => {
                const da = dialogDengan(/Input\/Ubah Akun Belanja/i);
                if (!da) throw new Error('Dialog Input/Ubah Akun Belanja tidak terbuka.');
                const jml = temukan(/^Jumlah/i, 'teks', da);
                catat('  Jumlah akun: ' + (jml ? jml.inp.value : '?'));
                if (jml && !jml.inp.value.replace(/\D/g, '').replace(/^0+$/, '')) throw new Error('Jumlah akun masih 0: detail belum tersimpan. Berhenti.');
                if (jml && jmlDetail > 1 && job.jumlahTotal && Number(jml.inp.value.replace(/\D/g, '')) !== Number(job.jumlahTotal)) {
                    // Kolom Jumlah di dialog ini hanya tampilan: SAKTI kadang menjumlah detail sebagai teks (muncul angka raksasa).
                    // Jangan berhenti di sini; angka sebenarnya diperiksa lewat Jumlah Total Belanja setelah akun tersimpan.
                    job.__jumlahAkunAneh = true;
                    catat('  ! Kolom Jumlah akun menampilkan ' + jml.inp.value + ' (bukan ' + job.jumlahTotal + '). Dianggap salah hitung tampilan SAKTI; diverifikasi lewat Jumlah Total Belanja setelah Simpan akun.');
                }
                if (jml && job.jumlahTotal && jmlDetail > 1) {
                    // Tampilan kolom bisa sudah benar tetapi model SAKTI masih berisi hasil penjumlahan teks (grid menampilkan angka raksasa).
                    // Karena itu SELALU diketik ulang dengan peristiwa papan ketik, bukan hanya diisi lewat setter.
                    const lama = jml.inp.value;
                    try { jml.inp.removeAttribute('readonly'); jml.inp.removeAttribute('disabled'); } catch (e) {}
                    await ketikAngka(jml.inp, String(job.jumlahTotal));
                    catat('  Ketik ulang kolom Jumlah akun: ' + lama + ' -> ' + jml.inp.value);
                    if (Number(jml.inp.value.replace(/\D/g, '')) !== Number(job.jumlahTotal)) throw new Error('Kolom Jumlah akun tidak bisa dikoreksi ke ' + job.jumlahTotal + ' (tampil: ' + jml.inp.value + '). Berhenti; kirim log dari awal.');
                }
                const b = simpanDi(da); if (!b) throw new Error('Tombol Simpan akun tidak ditemukan.');
                klik(b); await tunggu(2000);
                const masihTerbuka = dialogDengan(/Input\/Ubah Akun Belanja/i);
                if (jmlDetail > 1 && job.jumlahTotal && !masihTerbuka) {
                    await tunggu(600);
                    const sel = [...document.querySelectorAll('td')].filter(terlihat).map(td => bersih(td.textContent, 40)).filter(t => /^\d{1,3}(\.\d{3})+$/.test(t));
                    catat('  Jumlah di tabel Detail Akun Belanja: ' + (sel.join(' | ') || '?'));
                    const salah = sel.find(t => Number(t.replace(/\D/g, '')) !== Number(job.jumlahTotal) && t.replace(/\D/g, '').length > String(job.jumlahTotal).length + 2);
                    if (salah) throw new Error('SAKTI menyimpan Jumlah akun ' + salah + ' (seharusnya ' + job.jumlahTotal + '). Berhenti sebelum Simpan form utama; hapus draf lalu kirim log dari awal.');
                }
                return masihTerbuka ? 'dialog akun masih terbuka' : 'dialog akun tertutup';
            });
            await isiPotongan(job, langkah);
            if (job.simpanAkhir === false) { akhir = { ok: true }; catat('\n■ Selesai (simpanAkhir=false): Simpan form utama TIDAK ditekan.'); return log.join('\n'); }
            await langkah('Simpan form utama & baca No. Perintah Bayar', simpanFormUtama);
            akhir = { ok: true, nomor: (self.__skHasil || {}).nomor, spby: (self.__skHasil || {}).spby };
            catat('\n■ Selesai (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). Form utama tersimpan di SAKTI. Hapus data uji lewat tombol Hapus di SAKTI bila perlu.');
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }


    // ===== Daftarkan rekanan/supplier baru: Bendahara > Referensi > Referensi Wajib Pajak / Wajib Bayar =====
    // Klik menu berurutan; tiap tingkat dicari di bawah tingkat sebelumnya (nama menu seperti "Referensi" bisa muncul lebih dari sekali).
    async function bukaMenu(urutan) {
        let atas = -Infinity;
        const cari = (nama, dari) => [...document.querySelectorAll('a, span')].filter(terlihat).filter(x => nama.test(bersih(x.textContent, 80)) && !x.closest('.ui-dialog'))
            .map(x => ({ x, y: x.getBoundingClientRect().top })).filter(o => o.y >= dari - 4).sort((p, q) => p.y - q.y)[0];
        for (let i = 0; i < urutan.length; i++) {
            const nama = urutan[i];
            const el = await sampai(() => { const c = cari(nama, atas); return c ? c.x : null; }, 4000);
            if (!el) throw new Error('Menu "' + String(nama).replace(/^\/\^?|\$?\/[a-z]*$/g, '') + '" tidak ditemukan di sidebar SAKTI.');
            const y = el.getBoundingClientRect().top;
            // Tingkat yang anaknya sudah terlihat (menu sudah terbuka) tidak diklik lagi, agar tidak menutup.
            if (i < urutan.length - 1 && cari(urutan[i + 1], y)) { atas = y; continue; }
            atas = y; klik(el); await tunggu(900);
        }
    }
    function daftarIsian(root) {
        const teks = kumpulTeks(root);
        return [...root.querySelectorAll('input, textarea, p-dropdown')].filter(terlihat).map(e => { const i = e.matches('p-dropdown') ? (e.querySelector('input') || e) : e; return (labelGeo(i, teks) || '?') + (komponenEl(i) ? '[' + komponenEl(i).tagName.toLowerCase().replace('p-', '') + ']' : ''); }).slice(0, 20).join(', ');
    }
    const escRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Dialog yang tertinggal (mis. popup pencarian Wajib Pajak dari form Perintah Bayar) ditutup sebelum berpindah halaman.
    async function tutupDialogTersisa() {
        for (let i = 0; i < 4; i++) {
            const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat); if (!dlg.length) return i ? 'ditutup' : 'tidak ada dialog';
            const top = dlg[dlg.length - 1], judul = bersih((top.querySelector('.ui-dialog-title') || top).textContent, 40);
            const b = [...top.querySelectorAll('button')].filter(terlihat).find(x => /^\s*(Batal|Keluar|Tutup)\s*$/i.test(x.textContent) && !x.disabled) || top.querySelector('.ui-dialog-titlebar-close');
            if (!b) throw new Error('Dialog "' + judul + '" masih terbuka dan tidak ada tombol Batal/Keluar/Tutup.');
            catat('  menutup dialog "' + judul + '"'); klik(b); await tunggu(700);
        }
        if ([...document.querySelectorAll('.ui-dialog')].filter(terlihat).length) throw new Error('Dialog masih terbuka setelah ditutup.');
        return 'ditutup';
    }
    const daftarTombol = (root) => [...(root || document).querySelectorAll('button')].filter(terlihat).map(b => bersih(b.textContent, 22) || '(ikon)').slice(0, 25).join(' | ');
    const cariRekam = () => [...document.querySelectorAll('button')].filter(terlihat).find(b => !b.closest('.ui-dialog') && /^(rekam|rekam baru|tambah|baru)$/i.test(bersih(b.textContent, 30)));
    async function buatWajibPajak(job) {
        log = []; akhir = { ok: false, pesan: 'belum selesai' };
        const w = job.buatWP || {};
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            catat('Versi ekstensi: ' + chrome.runtime.getManifest().version + ' | daftarkan WP: "' + w.nama + '" | NPWP ' + w.npwp + ' | ' + (w.alamat || '-') + ', ' + (w.kabupaten || '-') + ', ' + (w.provinsi || '-'));
            await langkah('Tutup dialog yang tertinggal', tutupDialogTersisa);
            await langkah('Buka menu Bendahara > Referensi > Referensi Wajib Pajak / Wajib Setor', async () => {
                await bukaMenu([/^Bendahara$/i, /^Referensi$/i, /^Referensi\s+Wajib\s+Pajak/i]);
                const siap = await sampai(() => cariRekam() || [...document.querySelectorAll('p-radiobutton')].filter(terlihat).some(p => /rekanan|supplier/i.test(p.textContent)), 8000);
                if (!siap) throw new Error('Halaman Referensi Wajib Pajak belum menampilkan tombol Rekam maupun pilihan Rekanan/Supplier. Judul halaman: "' + bersih((kumpulTeks(document).find(c => /Referensi Wajib/i.test(c.t)) || {}).t, 60) + '". Tombol terlihat: ' + daftarTombol(document));
                return 'halaman terbuka';
            });
            await langkah('Klik Rekam', async () => {
                const radioAktif = () => [...document.querySelectorAll('p-radiobutton')].filter(terlihat).some(p => /rekanan|supplier/i.test(p.textContent) && !(p.querySelector('input') || {}).disabled);
                if (radioAktif()) return 'form sudah dalam mode rekam (radio aktif)';
                const b = cariRekam(); if (!b) throw new Error('Tombol Rekam tidak ada. Tombol terlihat: ' + daftarTombol(document));
                if (b.disabled) throw new Error('Tombol "' + bersih(b.textContent, 20) + '" nonaktif dan radio belum aktif.');
                klik(b); await tunggu(1200);
                if (!(await sampai(radioAktif, 4000))) throw new Error('Setelah menekan "' + bersih(b.textContent, 20) + '" radio Rekanan/Supplier masih nonaktif. Tombol terlihat: ' + daftarTombol(document));
                return 'ditekan "' + bersih(b.textContent, 20) + '"';
            });
            await langkah('Pilih jenis: Rekanan / Supplier', async () => {
                const rb = await sampai(() => [...document.querySelectorAll('p-radiobutton')].filter(terlihat).find(p => /rekanan|supplier/i.test(bersih(p.textContent, 60) + ' ' + ((p.querySelector('label') || {}).textContent || ''))), 5000);
                if (!rb) throw new Error('Pilihan radio Rekanan/Supplier tidak ditemukan (radio terlihat: ' + [...document.querySelectorAll('p-radiobutton')].filter(terlihat).map(p => bersih(p.textContent, 25)).join(' | ') + ').');
                const i = rb.querySelector('input'), kotak = rb.querySelector('.ui-radiobutton-box');
                const terpilih = () => !!((i && i.checked) || (kotak && /ui-state-active/.test(kotak.className)) || /ui-radiobutton-checked|p-radiobutton-checked/.test(rb.innerHTML));
                if (terpilih()) return 'sudah terpilih';
                const lbl = [...(rb.parentElement ? rb.parentElement.querySelectorAll('label') : [])].find(l => /rekanan|supplier/i.test(l.textContent));
                const percobaan = [kotak, rb.querySelector('label'), lbl, i, rb].filter(Boolean);
                for (const t of percobaan) {
                    if (t === i) { try { i.click(); } catch (e) { } } else klik(t);
                    await tunggu(500); if (terpilih()) return 'terpilih';
                }
                throw new Error('Radio Rekanan/Supplier tidak terpilih setelah ' + percobaan.length + ' percobaan klik. HTML: ' + rb.outerHTML.slice(0, 300));
            });
            await tunggu(600);
            const root = () => akar();
            catat('  isian terdeteksi: ' + daftarIsian(root()));
            const isi = async (nama, re, nilai, wajib) => {
                if (!nilai && !wajib) return;
                const f = await sampai(() => temukan(re, 'teks', root()), 3000);
                if (!f) { if (wajib) throw new Error('Isian ' + nama + ' tidak ditemukan. Isian terdeteksi: ' + daftarIsian(root())); catat('  (isian ' + nama + ' tidak ada, dilewati)'); return; }
                if (f.inp.disabled || f.inp.readOnly) { if (wajib) throw new Error('Isian ' + nama + ' terkunci.'); catat('  (isian ' + nama + ' terkunci, dilewati)'); return; }
                isiNilai(f.inp, String(nilai)); await tunggu(400);
                const sama = bersih(f.inp.value, 200) === bersih(String(nilai), 200) || (/\d/.test(nilai) && f.inp.value.replace(/\D/g, '') === String(nilai).replace(/\D/g, ''));
                if (!sama) throw new Error('Isian ' + nama + ' tidak menerima nilai (berisi: ' + f.inp.value + ').');
                catat('  ' + nama + ' = ' + bersih(f.inp.value, 60));
            };
            await langkah('Isi nama dan NPWP', async () => { await isi('Nama', /^Nama/i, w.nama, true); await isi('NPWP', /^NPWP/i, w.npwp, true); return 'terisi'; });
            await langkah('Isi nomor rekening dan alamat (bila ada)', async () => { await isi('Nomor rekening', /Rekening/i, w.rekening, false); await isi('Alamat', /^Alamat/i, w.alamat, false); return 'selesai'; });
            await langkah('Provinsi = ' + w.provinsi, async () => { const r = await pilihDropdown(/Provinsi/i, new RegExp(escRe(w.provinsi), 'i'), root(), true); await tunggu(1200); return r; });
            await langkah('Kabupaten/Kota = ' + w.kabupaten, async () => pilihDropdown(/Kabupaten|Kota/i, new RegExp(escRe(w.kabupaten), 'i'), root(), true));
            await langkah('Simpan Wajib Pajak', async () => {
                const sb = [...root().querySelectorAll('button')].filter(terlihat).filter(b => /^\s*Simpan\s*$/i.test(b.textContent) && !b.disabled).pop();
                if (!sb) throw new Error('Tombol Simpan di form Wajib Pajak tidak ditemukan/nonaktif. Isian terdeteksi: ' + daftarIsian(root()));
                klik(sb);
                let ok = false;
                for (let i = 0; i < 12 && !ok; i++) {
                    await tunggu(700);
                    const dlg = [...document.querySelectorAll('.ui-dialog')].filter(terlihat), top = dlg[dlg.length - 1];
                    const ya = top && [...top.querySelectorAll('button')].filter(terlihat).find(x => /^\s*(ya|yes|ok|oke|lanjut|simpan)\s*$/i.test(x.textContent) && !x.disabled);
                    if (ya && /simpan|yakin|konfirmasi|berhasil/i.test(top.textContent) && !/Rekanan|Supplier/i.test(top.textContent.slice(0, 40))) { catat('  konfirmasi: "' + bersih(top.textContent, 100) + '" -> klik ' + bersih(ya.textContent, 15)); klik(ya); await tunggu(1200); continue; }
                    const msg = [...document.querySelectorAll('.ui-growl-message, .ui-toast-message, .ui-messages, .ui-message, [class*="toast"]')].filter(terlihat).map(x => bersih(x.textContent, 140)).filter(Boolean);
                    if (msg.length) catat('  pesan SAKTI: ' + msg.join(' | '));
                    if (msg.some(m => /gagal|tidak valid|sudah ada|sudah terdaftar|wajib diisi|salah/i.test(m))) throw new Error('SAKTI menolak: ' + msg.join(' | '));
                    if (msg.some(m => /berhasil|tersimpan|sukses/i.test(m))) ok = true;
                    const sbSekarang = [...root().querySelectorAll('button')].filter(terlihat).find(b => /^\s*Simpan\s*$/i.test(b.textContent));
                    if (!sbSekarang || sbSekarang.disabled) ok = true;
                }
                if (!ok) throw new Error('Tidak ada tanda Wajib Pajak tersimpan. Periksa layar SAKTI.');
                return 'tersimpan';
            });
            akhir = { ok: true, pesan: 'Wajib Pajak terdaftar' };
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }

    // ===== Mode penuh: dipicu dari SiMAB (tanpa panel) =====
    // Membuka halaman Mencatat Perintah Bayar sendiri bila belum terbuka (v0.8.4). Urutan cara:
    //  1) tutup dialog yang tertinggal, 2) klik menu sidebar Pembayaran > RUH Pembayaran > Mencatat Perintah Bayar
    //  (sidebar yang menciut dibuka dulu), 3) ketik di kotak "Pencarian Menu" lalu klik hasilnya.
    // Mengembalikan true bila halaman terbuka; bila gagal, ringkasan menu yang terlihat dicatat di job.__navLog.
    async function pastikanHalaman(job, h) {
        h = h || { ada: () => /Mencatat Perintah Bayar/i.test(document.title) || document.body.innerText.includes('Detail Perintah Bayar'), urutan: [/^Pembayaran$/i, /^RUH Pembayaran$/i, /^Mencatat Perintah Bayar$/i], kotak: 'Mencatat Perintah Bayar' };
        const ada = h.ada;
        const nav = []; if (job) job.__navLog = nav;
        if (ada()) return true;
        try { await tutupDialogTersisa(); } catch (e) { nav.push('dialog: ' + e.message); }
        if (ada()) return true;
        const urutan = h.urutan;
        const cari = (nama) => [...document.querySelectorAll('a, span, li')].filter(terlihat).find(x => nama.test(bersih(x.textContent, 60)) && !x.closest('.ui-dialog') && !x.querySelector('a, li'));
        const bukaSidebar = async () => {      // sidebar menciut: tombol hamburger di bilah atas
            if (cari(urutan[0]) || cari(urutan[urutan.length - 1])) return;
            const tg = [...document.querySelectorAll('a, button, i, span, div')].filter(terlihat).find(x => /menu-button|hamburger|sidebar-toggle|toggle-menu|layout-menu-button|menu-toggle/i.test(String(x.className || '')));
            if (tg) { nav.push('membuka sidebar'); klik(tg); await tunggu(900); }
        };
        // Cara 1: sidebar
        for (let coba = 0; coba < 2 && !ada(); coba++) {
            await bukaSidebar();
            let mulai = 0;
            for (let i = urutan.length - 1; i >= 0; i--) if (cari(urutan[i])) { mulai = i; break; }     // grup yang sudah terbuka tidak diklik lagi (klik = menutup)
            for (let i = mulai; i < urutan.length; i++) {
                const el = cari(urutan[i]);
                if (!el) { nav.push('menu "' + urutan[i].source + '" tidak terlihat'); break; }
                klik(el); await tunggu(900);
            }
            if (await sampai(ada, 8000)) return true;
        }
        // Cara 2: kotak Pencarian Menu
        const kotak = [...document.querySelectorAll('input[placeholder="Pencarian Menu"]')].find(terlihat) || document.querySelector('input[placeholder="Pencarian Menu"]');
        if (kotak) {
            nav.push('memakai Pencarian Menu');
            for (let coba = 0; coba < 2 && !ada(); coba++) {
                await ketik(kotak, h.kotak); await tunggu(900);
                const hasil = await sampai(() => cari(urutan[urutan.length - 1]), 4000);
                if (!hasil) { nav.push('hasil pencarian menu kosong'); continue; }
                klik(hasil);
                if (await sampai(ada, 8000)) { try { await ketik(kotak, ''); } catch (e) { } return true; }
            }
        } else nav.push('kotak Pencarian Menu tidak ada');
        const menu = [...document.querySelectorAll('a')].filter(terlihat).map(x => bersih(x.textContent, 24)).filter(Boolean).slice(0, 14).join(' | ');
        nav.push('menu yang terlihat: ' + (menu || '(kosong)') + ' | judul: ' + bersih(document.title, 50));
        return false;
    }
    async function simpanBast(job) {
        self.__skHasil = null; const mulai = Date.now();
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            if (job.simpanAkhir === false) { akhir = { ok: true }; catat('\n■ Selesai (simpanAkhir=false): Simpan form utama TIDAK ditekan.'); return log.join('\n'); }
            await langkah('Simpan form utama & baca No. Perintah Bayar', simpanFormUtama);
            akhir = { ok: true, nomor: (self.__skHasil || {}).nomor, spby: (self.__skHasil || {}).spby };
            catat('\n■ Selesai (' + Math.round((Date.now() - mulai) / 1000) + ' dtk). Perintah bayar (BAST) tersimpan di SAKTI.');
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }
    // Lanjutkan setelah RAGU di Lampiran BAST: baris sudah dipilih manual; periksa total, isi Uraian.
    async function lanjutBast(job) {
        log = []; akhir = { ok: false, pesan: 'belum selesai' };
        const langkah = async (nama, fn) => { catat('▶ ' + nama); try { const r = await fn(); catat('  ✓ ' + (r || 'ok')); return r; } catch (e) { catat('  ✗ ' + e.message); throw e; } };
        try {
            await pilihBast(job, langkah);
            const f = temukan(/^Uraian$/i, 'teks', document);
            const tas = [...document.querySelectorAll('textarea')].filter(x => terlihat(x) && !x.closest('.ui-dialog') && !x.disabled && !x.readOnly);
            const t = (f && f.inp) || tas[0];
            if (!t) throw new Error('Isian Uraian tidak ditemukan.');
            isiNilai(t, job.uraian); await tunggu(400);
            await isiPotongan(job, langkah);
            akhir = { ok: true };
        } catch (e) { akhir = { ok: false, pesan: e.message }; catat('\n■ BERHENTI (ekstensi v' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?') + '): ' + e.message); }
        return log.join('\n');
    }
    const RAGU = /RAGU|Wajib Pajak masih cocok|Tidak ada Wajib Pajak|Tidak ada baris yang cocok/i;
    async function proses(job, reqId, laporKu) {
        self.__skJob = job; job.simpanAkhir = job.simpanAkhir !== false;
        const lapor = laporKu || ((o) => { try { chrome.runtime.sendMessage(Object.assign({ type: 'sakti-hasil', reqId }, o)); } catch (e) { } });
        if (self.__skSibuk) { lapor({ status: 'galat', pesan: 'Masih ada proses SAKTI yang berjalan.' }); return; }
        self.__skSibuk = true;
        try {
            if (job.buatWP && !job.__wpDibuat) {      // supplier belum ada di SAKTI: daftarkan dulu, lalu rekam SPBy dari awal
                lapor({ status: 'jalan', pesan: 'Mendaftarkan "' + job.buatWP.nama + '" di Referensi Wajib Pajak SAKTI...' });
                const lw = await buatWajibPajak(job);
                if (!akhir.ok) { lapor({ status: 'galat', pesan: 'Gagal mendaftarkan Wajib Pajak: ' + akhir.pesan, log: lw }); return; }
                job.__wpDibuat = true; job.namaWP = job.buatWP.nama; job.npwp = '';
            }
            if (job.perjadin && job.cara === 'LS') {      // perjalanan dinas dibayar LS: halaman Catat/Ubah SPP
                lapor({ status: 'jalan', pesan: 'Membuka halaman Catat/Ubah SPP...' });
                if (!(await pastikanHalaman(job, halamanSpp()))) { lapor({ status: 'galat', pesan: 'Halaman Catat/Ubah SPP tidak bisa dibuka otomatis. Buka manual: Pembayaran > RUH Pembayaran > Catat/Ubah SPP.', log: 'Navigasi otomatis:\n' + (job.__navLog || []).join('\n') }); return; }
                job.__lapor = (t) => lapor({ status: 'jalan', pesan: t });
                lapor({ status: 'jalan', pesan: 'Merekam SPP LS perjalanan dinas (E-Perjadin)...' });
                const ll = await jalankanPerjadinLS(job);
                if (!akhir.ok) { lapor({ status: RAGU.test(akhir.pesan) ? 'ragu' : 'galat', pesan: akhir.pesan, log: ll }); return; }
                lapor({ status: 'sukses', nomor: akhir.nomor, spby: akhir.spby, pesan: 'SPP LS tersimpan di SAKTI.', log: ll });
                return;
            }
            lapor({ status: 'jalan', pesan: 'Membuka form Mencatat Perintah Bayar...' });
            if (!(await pastikanHalaman(job))) { lapor({ status: 'galat', pesan: 'Halaman Mencatat Perintah Bayar tidak bisa dibuka otomatis. Buka manual: Pembayaran > RUH Pembayaran > Mencatat Perintah Bayar.', log: 'Navigasi otomatis:\n' + (job.__navLog || []).join('\n') }); return; }
            job.__lapor = (t) => lapor({ status: 'jalan', pesan: t });
            if (job.perjadin) {      // perjalanan dinas (akun 524): alur E-Perjadin, tanpa detail akun
                lapor({ status: 'jalan', pesan: 'Merekam perintah bayar perjalanan dinas (E-Perjadin)...' });
                const lp = await jalankanPerjadin(job);
                if (!akhir.ok) { lapor({ status: RAGU.test(akhir.pesan) ? 'ragu' : 'galat', pesan: akhir.pesan, log: lp }); return; }
                lapor({ status: 'sukses', nomor: akhir.nomor, spby: akhir.spby, pesan: 'Tersimpan di SAKTI.', log: lp });
                return;
            }
            if (!job.__prog && !job.__bastSelesai) {      // tahap isi form belum selesai (atau belum pernah jalan); bila sudah, lanjut dari detail yang tertunda
                lapor({ status: 'jalan', pesan: 'Mengisi form SAKTI...' });
                let l1 = await (job.bast && job.__bastPilih && job.__bastMulai ? lanjutBast(job) : (job.__bastMulai = !!job.bast, jalankan(job)));
                // SAKTI kadang kembali sendiri ke daftar Perintah Bayar setelah pemilihan WP (form terkunci): ulang dari Rekam satu kali.
                if (!akhir.ok && /Isian Uraian terkunci/.test(akhir.pesan) && !job.__ulangRekam) {
                    job.__ulangRekam = true; lapor({ status: 'jalan', pesan: 'SAKTI kembali ke daftar Perintah Bayar; mengulang dari tombol Rekam...' });
                    await tunggu(4000);
                    const l1b = await jalankan(job);
                    l1 = l1 + '\n\n===== DIULANG dari Rekam (form sempat terkunci) =====\n' + l1b;
                }
                if (akhir.ok && job.bast) job.__bastSelesai = true;
                if (!akhir.ok) { lapor({ status: /^WP_TIDAK_ADA/.test(akhir.pesan) && !job.__wpDibuat ? 'butuh-wp' : RAGU.test(akhir.pesan) ? 'ragu' : 'galat', pesan: akhir.pesan.replace(/^WP_TIDAK_ADA:\s*/, ''), nama: job.namaWP, log: l1 }); return; }
            }
            if (job.bast) {      // akun dengan BAST: detail sudah terisi otomatis, tinggal simpan form utama
                lapor({ status: 'jalan', pesan: 'Menyimpan perintah bayar...' });
                const lb = await simpanBast(job);
                if (!akhir.ok) { lapor({ status: RAGU.test(akhir.pesan) ? 'ragu' : 'galat', pesan: akhir.pesan, log: lb }); return; }
                lapor({ status: 'sukses', nomor: akhir.nomor, spby: akhir.spby, pesan: 'Tersimpan di SAKTI.', log: lb });
                return;
            }
            lapor({ status: 'jalan', pesan: 'Menyimpan detail dan perintah bayar...' });
            const l2 = await lanjutkan(job);
            if (!akhir.ok) { lapor({ status: RAGU.test(akhir.pesan) ? 'ragu' : 'galat', pesan: akhir.pesan, log: l2 }); return; }
            lapor({ status: 'sukses', nomor: akhir.nomor, spby: akhir.spby, pesan: 'Tersimpan di SAKTI.', log: l2 });
        } catch (e) { lapor({ status: 'galat', pesan: e.message || String(e) }); }
        finally { self.__skSibuk = false; }
    }
    try {
        chrome.runtime.onMessage.addListener((m) => {
            if (!m) return;
            if (m.type === 'jalankan-penuh') proses(m.job, m.reqId);
            else if (m.type === 'lanjut-penuh' && self.__skJob) proses(self.__skJob, m.reqId);
        });
    } catch (e) { }

    const CONTOH = {
        tanggal: new Date().toISOString().slice(0, 10), jenis: 'TUP', sumberDana: 'RM', program: '015.09.WA',
        noRegister: '00000001', namaWP: 'Kantor Pos Denpasar', npwp: '', uraian: 'UJI COBA - jangan disimpan', aktifitas: '4701', kro: 'EBA', lokasi: '22.51',
        akun: '521111', jumlah: 2000, itemUraian: '', itemPagu: 0, interkoneksi: '', simpanAkhir: true
    };
    function panel() {
        const lama = document.getElementById('sk-rn'); if (lama) { lama.remove(); return; }
        const w = document.createElement('div'); w.id = 'sk-rn';
        w.style.cssText = 'position:fixed;right:12px;bottom:44px;z-index:2147483646;width:430px;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:12px;font:12px sans-serif;color:#111;box-shadow:0 10px 30px rgba(0,0,0,.25)';
        const jd = document.createElement('b'); let ver = '?'; try { ver = chrome.runtime.getManifest().version; } catch (e) { }
        jd.textContent = 'Uji isi form SAKTI - v' + ver;
        const ta = document.createElement('textarea'); ta.style.cssText = 'width:100%;height:150px;margin-top:6px;font:11px monospace'; ta.value = JSON.stringify(CONTOH, null, 1);
        const lg = document.createElement('pre'); lg.id = 'sk-rn-log'; lg.style.cssText = 'height:190px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;margin:8px 0;white-space:pre-wrap;font:11px monospace';
        const b1 = document.createElement('button'); b1.textContent = 'Jalankan'; b1.style.cssText = 'padding:6px 14px;background:#16a34a;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        const b2 = document.createElement('button'); b2.textContent = 'Salin log'; b2.style.cssText = 'padding:6px 14px;background:#0071e3;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        const b4 = document.createElement('button'); b4.textContent = 'Lanjutkan (resume)'; b4.style.cssText = 'padding:6px 14px;background:#f59e0b;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        const b3 = document.createElement('button'); b3.textContent = 'Tutup'; b3.style.cssText = 'padding:6px 14px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer';
        b1.onclick = async () => { let job; try { job = JSON.parse(ta.value); } catch (e) { lg.textContent = 'JSON tidak valid: ' + e.message; return; } b1.disabled = true; lg.textContent = ''; await jalankan(job); b1.disabled = false; };
        b2.onclick = () => { const t = document.createElement('textarea'); t.value = lg.textContent; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); b2.textContent = 'Tersalin'; } catch (e) { } t.remove(); };
        b4.onclick = async () => { let job; try { job = JSON.parse(ta.value); } catch (e) { lg.textContent = 'JSON tidak valid: ' + e.message; return; } b1.disabled = b4.disabled = true; lg.textContent = ''; await lanjutkan(job); b1.disabled = b4.disabled = false; };
        b3.onclick = () => w.remove();
        const bar = document.createElement('div'); bar.append(b1, b4, b2, b3);
        w.append(jd, ta, lg, bar); document.body.appendChild(w);
    }
    const tb = document.createElement('button');
    tb.textContent = 'SiMAB: uji isi form'; tb.style.cssText = 'position:fixed;left:8px;bottom:36px;z-index:2147483000;padding:5px 10px;font:11px sans-serif;background:#16a34a;color:#fff;border:0;border-radius:8px;opacity:.9;cursor:pointer';
    tb.onclick = panel;
    // tombol melayang 'uji isi form' dihapus (panel masih bisa dipanggil dari konsol: self.__skRunner.panel)
    self.__skRunner = { panel, isiTeks, tglSakti, isiPotongan, pilihBast, lanjutBast, simpanBast, jalankan, jalankanPerjadin, lanjutkan, buatWajibPajak, bukaMenu, pastikanHalaman, proses };
})();
