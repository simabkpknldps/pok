/**
 * Kirim kegiatan ke SAKTI lewat ekstensi (ekstensi-sakti/).
 *  - Pengaturan per pegawai (di browser ini): catat otomatis saat simpan kuitansi, jenis perintah bayar bawaan.
 *  - window.saktiAutoKirim(data, el)   : dipakai Jarwo setelah kuitansi tersimpan.
 *  - window.saktiKirimDenganJenis(row) : dipakai tombol "Kirim ke SAKTI" di halaman Kegiatan.
 * Hasil: nomor SPBy dari SAKTI ditulis di awal uraian "(SPBy-1088) ..." dan sakti_status = 'sudah'.
 * Perjalanan dinas (akun 524) belum didukung: disimpan seperti biasa.
 */
(function () {
    const KONF = { program: '015.09.WA', aktifitas: '4701', kro: 'EBA', lokasi: '22.51', noRegister: '00000001' };
    const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { } return null; };
    const nip = () => ls('nip') || '';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ---- pengaturan ----
    const pref = {
        auto: () => ls('saktiAuto_' + nip()) !== '0',                 // bawaan: aktif
        setAuto: (b) => ls('saktiAuto_' + nip(), b ? '1' : '0'),
        jenis: () => (ls('saktiJenis_' + nip()) === 'TUP' ? 'TUP' : 'UP'),
        setJenis: (j) => ls('saktiJenis_' + nip(), j === 'TUP' ? 'TUP' : 'UP')
    };
    window.saktiPref = pref;

    const akunDari = (mak) => (String(mak || '').match(/\d{6}/) || [''])[0];
    const bisaKirim = (mak) => { const a = akunDari(mak); return !!a && !/^524/.test(a); };
    window.saktiBisaKirim = bisaKirim;
    const hariIni = () => new Date().toISOString().slice(0, 10);

    function buatJob(d) {
        const akun = akunDari(d.mak);
        let sd = String(d.sd || '').toUpperCase();
        if (!sd) sd = /PNBP/i.test(d.mak) ? 'PNBP' : (/\bRM\b/i.test(d.mak) ? 'RM' : '');
        let tgl = String(d.tglBayar || d.tglMulai || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || tgl > hariIni()) tgl = hariIni();
        return {
            tanggal: tgl, jenis: d.jenis === 'TUP' ? 'TUP' : 'UP', sumberDana: sd || 'RM', program: KONF.program, noRegister: KONF.noRegister,
            namaWP: String(d.pelaksana || '').trim(), npwp: '', uraian: String(d.uraian || '').replace(/^\s*\(SPBy-\d+\)\s*/i, '').trim(),
            aktifitas: KONF.aktifitas, kro: KONF.kro, lokasi: KONF.lokasi, akun, jumlah: Math.round(Number(d.jumlah) || 0),
            itemUraian: '', itemPagu: 0, petunjukItem: String(d.petunjukItem || '').trim(), interkoneksi: '', selaluCek: akun === '521115', simpanAkhir: true
        };
    }

    // ---- komunikasi dengan ekstensi ----
    let reqSeq = 0, aktifReq = null;
    const dengar = {};      // reqId -> fungsi(pesan)
    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data) return;
        const m = e.data;
        if ((m.simab === 'sakti-hasil' || m.simab === 'sakti-ack') && dengar[m.reqId]) dengar[m.reqId](m);
    });
    const kirimPerintah = (cmd, reqId, job) => window.postMessage({ simabCmd: cmd, reqId, job }, location.origin);

    // ---- tampilan ----
    function kotak() {
        let o = document.getElementById('sk-kirim'); if (o) o.remove();
        o = document.createElement('div'); o.id = 'sk-kirim';
        o.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px';
        o.innerHTML = '<div style="background:#fff;border-radius:14px;max-width:440px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.3);font:14px system-ui,sans-serif;color:#0f172a"><div id="sk-k-isi"></div></div>';
        document.body.appendChild(o);
        return { tutup: () => o.remove(), isi: (h) => { const x = o.querySelector('#sk-k-isi'); if (x) x.innerHTML = h; return x; } };
    }
    const tbl = (c, t) => `<button type="button" data-a="${c}" style="padding:7px 14px;border-radius:9px;border:0;cursor:pointer;margin:6px 6px 0 0;${c === 'tutup' || c === 'batal' ? 'background:#e2e8f0;color:#334155' : 'background:#0284c7;color:#fff'}">${t}</button>`;

    async function tulisHasil(d, spby) {
        const n = String(spby).replace(/\D/g, '');
        const dasar = String(d.uraian || '').replace(/^\s*\(SPBy-\d+\)\s*/i, '');
        const { error } = await sb.from('kegiatan').update({ uraian: '(SPBy-' + n + ') ' + dasar, sakti_status: 'sudah', sakti_pada: new Date().toISOString() }).eq('id', d.id);
        if (error) throw new Error(error.message);
        if (window.kgLoadData) try { window.kgLoadData(true); } catch (_) { }
    }

    // data: {id, mak, uraian, pelaksana, tglBayar, tglMulai, jumlah, jenis}
    function kirimKegiatan(d) {
        return new Promise((selesai) => {
            if (!bisaKirim(d.mak)) { alert('Perjalanan dinas (akun 524) belum didukung untuk pencatatan otomatis ke SAKTI.'); return selesai({ status: 'tidak' }); }
            if (!(window.saktiAktif && window.saktiAktif())) { alert('Sesi SAKTI tidak aktif. Buka dan login SAKTI di tab lain, lalu coba lagi.'); return selesai({ status: 'tidak' }); }
            if (aktifReq) { alert('Masih ada proses SAKTI yang berjalan.'); return selesai({ status: 'tidak' }); }
            const reqId = 'r' + Date.now() + '_' + (++reqSeq), k = kotak();
            aktifReq = reqId;
            let job = buatJob(d);
            (async () => {   // sumber dana (RM/PNBP) dan nama detail POK sebagai petunjuk pemilihan detail COA
                try {
                    await waitSupabaseAuthReady();
                    const { data } = await sb.from('pok').select('sd,uraian').eq('kode', String(d.mak).trim()).eq('kantor_id', getKantorAktif()).eq('tahun', await getTahunAktif()).limit(1);
                    if (data && data[0]) job = buatJob(Object.assign({}, d, { sd: d.sd || data[0].sd, petunjukItem: d.petunjukItem || data[0].uraian }));
                } catch (_) { }
            })().then(mulaiKirim);
            function mulaiKirim() {
            let batas = null;
            const akhiri = (hasil) => { clearTimeout(batas); delete dengar[reqId]; aktifReq = null; selesai(hasil); };
            const jalan = (txt) => { k.isi(`<div style="font-weight:600;margin-bottom:6px">Mencatat ke SAKTI</div><div style="color:#475569">${esc(txt)}</div><div style="margin-top:10px;font-size:12px;color:#64748b">Jangan menutup tab SAKTI sampai selesai. Kegiatan: ${esc(job.uraian.slice(0, 80))} (Rp ${job.jumlah.toLocaleString('id-ID')})</div>`); };
            const galat = (pesan, log) => {
                const ekor = String(log || '').split('\n').slice(-18).join('\n');
                const x = k.isi(`<div style="font-weight:600;color:#b91c1c;margin-bottom:6px">Gagal mencatat ke SAKTI</div><div style="color:#334155">${esc(pesan)}</div>${ekor ? `<details style="margin-top:8px;font-size:11px"><summary style="cursor:pointer;color:#64748b">Rincian langkah (untuk dikirim ke pengembang)</summary><pre style="white-space:pre-wrap;max-height:180px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:8px;border-radius:8px;margin-top:4px;user-select:all">${esc(ekor)}</pre></details>` : ''}<div style="margin-top:8px;font-size:12px;color:#64748b">Data tetap tersimpan di SiMAB. Bisa dikirim ulang lewat menu aksi "Kirim ke SAKTI".</div>${tbl('tutup', 'Tutup')}`);
                x.querySelector('[data-a=tutup]').onclick = () => { k.tutup(); akhiri({ status: 'galat', pesan }); };
            };
            const ragu = (pesan) => {
                const x = k.isi(`<div style="font-weight:600;color:#b45309;margin-bottom:6px">Cek detil SiMAB</div><div style="color:#334155">${esc(pesan)}</div><ol style="margin:8px 0 0 18px;font-size:13px;color:#475569"><li>Klik <b>Buka SAKTI</b>: popup pilihan sudah terbuka di sana.</li><li>Sorot baris yang benar (bila perlu klik Pilih/Ok sendiri).</li><li>Kembali ke sini, klik <b>Lanjutkan (resume)</b>.</li></ol>${tbl('buka', 'Buka SAKTI')}${tbl('resume', 'Lanjutkan (resume)')}${tbl('batal', 'Batalkan')}`);
                x.querySelector('[data-a=buka]').onclick = () => kirimPerintah('fokus-sakti', 'f' + Date.now());
                x.querySelector('[data-a=resume]').onclick = () => { jalan('Melanjutkan di SAKTI...'); armBatas(); kirimPerintah('lanjut-sakti', reqId); };
                x.querySelector('[data-a=batal]').onclick = () => { k.tutup(); akhiri({ status: 'batal' }); };
            };
            const armBatas = () => { clearTimeout(batas); batas = setTimeout(() => galat('Tidak ada jawaban dari SAKTI dalam 4 menit. Periksa tab SAKTI.'), 240000); };
            dengar[reqId] = async (m) => {
                if (m.simab === 'sakti-ack') { if (!m.ok) galat(m.pesan || 'Ekstensi tidak merespons. Pastikan ekstensi aktif dan tab SAKTI sudah di-refresh.'); return; }
                armBatas();
                if (m.status === 'jalan') jalan(m.pesan || 'Memproses...');
                else if (m.status === 'ragu') { clearTimeout(batas); ragu(m.pesan || 'Perlu memilih detail.'); }
                else if (m.status === 'galat') { clearTimeout(batas); galat(m.pesan || 'Terjadi kesalahan.', m.log); }
                else if (m.status === 'sukses') {
                    clearTimeout(batas);
                    try {
                        await waitSupabaseAuthReady();
                        await tulisHasil(d, m.spby);
                        const x = k.isi(`<div style="font-weight:600;color:#166534;margin-bottom:6px">✅ Tercatat di SAKTI</div><div>No. Perintah Bayar: <b>${esc(m.nomor || '')}</b></div><div style="margin-top:4px">Uraian di SiMAB kini diawali <b>(${esc(m.spby)})</b> dan ditandai sudah di SAKTI.</div><div style="margin-top:8px;font-size:12px;color:#64748b">Potongan pajak (bila ada) diisi manual di SAKTI.</div>${tbl('tutup', 'Tutup')}`);
                        x.querySelector('[data-a=tutup]').onclick = () => { k.tutup(); akhiri({ status: 'sukses', spby: m.spby, nomor: m.nomor }); };
                    } catch (e) { galat('Tersimpan di SAKTI (' + (m.nomor || '?') + ') tetapi gagal memperbarui SiMAB: ' + (e.message || e) + '. Isi manual: (' + m.spby + ').'); }
                }
            };
            jalan('Menghubungi ekstensi...'); armBatas();
            kirimPerintah('kirim-sakti', reqId, job);
            }
        });
    }
    window.saktiKirimKegiatan = kirimKegiatan;

    // Dipanggil Jarwo setelah kuitansi tersimpan
    window.saktiAutoKirim = function (d, el) {
        if (!d || !pref.auto()) return;
        const info = (t) => { if (el) el.insertAdjacentHTML('beforeend', `<div style="font-size:12px;color:#64748b;margin-top:4px">${t}</div>`); };
        if (!bisaKirim(d.mak)) return;
        if (!(window.saktiAktif && window.saktiAktif())) { info('ℹ SAKTI tidak aktif: data hanya tersimpan di SiMAB. Kirim nanti lewat menu aksi "Kirim ke SAKTI" di halaman Kegiatan.'); return; }
        info('⏳ Mencatat ke SAKTI... ikuti jendela yang muncul.');
        kirimKegiatan(d).then(r => { if (r.status === 'sukses') info('✅ Tercatat di SAKTI sebagai ' + esc(r.spby) + '.'); else if (r.status === 'galat' || r.status === 'batal') info('⚠ Belum tercatat di SAKTI. Bisa dikirim lewat menu aksi "Kirim ke SAKTI".'); });
    };

    // Tombol "Kirim ke SAKTI" di halaman Kegiatan: pilih UP/TUP lalu kirim
    window.saktiKirimDenganJenis = function (row) {
        if (!bisaKirim(row.B)) { alert('Perjalanan dinas (akun 524) belum didukung untuk pencatatan otomatis ke SAKTI. Alurnya berbeda dan akan diatur terpisah.'); return; }
        if (!(window.saktiAktif && window.saktiAktif())) { alert('Sesi SAKTI tidak aktif. Buka dan login SAKTI di tab lain, lalu coba lagi.'); return; }
        const k = kotak(), j = pref.jenis();
        const x = k.isi(`<div style="font-weight:600;margin-bottom:6px">Kirim ke SAKTI</div><div style="color:#475569;font-size:13px">${esc(row.C)}<br>${esc(row.D)} · Rp ${(Number(row.M) || 0).toLocaleString('id-ID')}</div><div style="margin-top:10px">Jenis Perintah Bayar:
            <label style="margin-left:8px"><input type="radio" name="skj" value="UP" ${j === 'UP' ? 'checked' : ''}> UP</label>
            <label style="margin-left:8px"><input type="radio" name="skj" value="TUP" ${j === 'TUP' ? 'checked' : ''}> TUP</label></div>${tbl('kirim', 'Kirim')}${tbl('batal', 'Batal')}`);
        x.querySelector('[data-a=batal]').onclick = () => k.tutup();
        x.querySelector('[data-a=kirim]').onclick = () => {
            const jenis = x.querySelector('input[name=skj]:checked').value; k.tutup();
            kirimKegiatan({ id: row.A, mak: row.B, sd: (window.kgSdUntuk ? window.kgSdUntuk(row.B) : ''), uraian: row.C, pelaksana: row.D, tglBayar: row.J, tglMulai: row.G, jumlah: row.M, jenis });
        };
    };

    // Tab "SAKTI" di Pengaturan
    window.csRenderSakti = function (popup) {
        const box = popup.querySelector('#cs-tabSakti'); if (!box) return;
        const aktif = window.saktiAktif && window.saktiAktif();
        box.innerHTML = `
            <p class="text-sm text-slate-500">Pengaturan ini berlaku untuk akun Anda di browser ini. Pencatatan ke SAKTI membutuhkan ekstensi SiMAB-SAKTI dan tab SAKTI yang sudah login.</p>
            <div class="text-sm px-3 py-2 rounded-lg ${aktif ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}">Status sesi SAKTI saat ini: <b>${aktif ? 'aktif' : 'tidak aktif'}</b></div>
            <label class="flex items-start gap-3 px-3 py-2 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 text-sm text-slate-700">
                <input id="cs-saktiAuto" type="checkbox" class="w-4 h-4 mt-0.5" ${pref.auto() ? 'checked' : ''}>
                <span><b>Catat otomatis ke SAKTI</b> saat menyimpan kuitansi lewat Jarwo (bila sesi SAKTI aktif).<br><span class="text-xs text-slate-500">Bila dimatikan, penyimpanan berjalan seperti biasa. Kegiatan tetap bisa dikirim kapan saja lewat menu aksi "Kirim ke SAKTI" di halaman Kegiatan.</span></span>
            </label>
            <div class="flex items-center gap-3 px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-700">
                <span>Jenis Perintah Bayar bawaan:</span>
                <select id="cs-saktiJenis" class="border border-slate-300 rounded-lg px-2 py-1"><option value="UP" ${pref.jenis() === 'UP' ? 'selected' : ''}>UP</option><option value="TUP" ${pref.jenis() === 'TUP' ? 'selected' : ''}>TUP</option></select>
            </div>
            <p class="text-xs text-slate-500">Perjalanan dinas (akun 524) belum ikut pencatatan otomatis; disimpan seperti biasa.</p>`;
        box.querySelector('#cs-saktiAuto').onchange = (e) => pref.setAuto(e.target.checked);
        box.querySelector('#cs-saktiJenis').onchange = (e) => pref.setJenis(e.target.value);
    };
    window.__saktiBuatJob = buatJob;
})();
