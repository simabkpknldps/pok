/**
 * Kirim kegiatan ke SAKTI lewat ekstensi (ekstensi-sakti/).
 *  - Pengaturan per pegawai (di browser ini): catat otomatis saat simpan kuitansi, jenis perintah bayar bawaan.
 *  - window.saktiAutoKirim(data, el)   : dipakai Jarwo setelah kuitansi tersimpan.
 *  - window.saktiKirimDenganJenis(row) : dipakai tombol "Kirim ke SAKTI" di halaman Kegiatan.
 * Hasil: nomor SPBy dari SAKTI ditulis di awal uraian "(SPBy-1088) ..." dan sakti_status = 'sudah'.
 * Perjalanan dinas (akun 524): tidak otomatis; hanya lewat tombol "Kirim ke SAKTI" -> js/sakti-perjadin.js (unggah DNP, cocokkan, kirim lewat E-Perjadin).
 */
(function () {
    // Kegiatan di bawah Program CD (selebihnya Program WA Dukungan Manajemen): 4796 KES, 4798 Pengelolaan Aset (DIPA 538065 TA 2026).
    const PROGRAM_CD = ['4796', '4798'];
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
    const AKUN_BAST = ['521811'];      // akun yang direkam lewat "Ada BAST" (detail terisi otomatis dari Lampiran BAST di SAKTI)
    const perjadin524 = (mak) => /^524/.test(akunDari(mak));
    window.saktiBisaKirim = (mak) => !!akunDari(mak);
    const hariIni = () => new Date().toISOString().slice(0, 10);

    // Nama item dinormalkan. HARUS sama dengan nm di ekstensi-sakti/pilih.js.
    const NPWP_DEFAULT = '010000000903000';   // NPWP bawaan SAKTI untuk rekanan tanpa NPWP
    const nmItem = s => String(s || '').toLowerCase().replace(/^\s*\d+\s*[-.]\s*/, '').replace(/\(\s*pagu dana[^)]*\)/g, '').replace(/[^a-z0-9]+/g, '');
    const urutKode = k => parseInt(String(k).split('.').pop(), 10) || 0;

    // Petunjuk pemilihan detail di SAKTI dari POK: sumber dana, nama detail, urutan di antara detail kembar (satu akun), nama RO/sub komponen.
    async function petunjukDetail(mak) {
        const kode = String(mak || '').trim(), segs = kode.split('.');
        const h = { sd: '', uraian: '', ordinal: 0, kembar: 1, lok: { ro: segs[2] || '', komp: segs[3] || '', sub: segs[4] || '', roNama: '', subNama: '' } };
        try {
            await waitSupabaseAuthReady();
            const kantor = getKantorAktif(), tahun = await getTahunAktif(), akunKode = segs.slice(0, 6).join('.');
            const [det, atas] = await Promise.all([
                sb.from('pok').select('kode,uraian,sd').eq('kantor_id', kantor).eq('tahun', tahun).like('kode', akunKode + '.%'),
                sb.from('pok').select('kode,uraian').eq('kantor_id', kantor).eq('tahun', tahun).in('kode', [segs.slice(0, 3).join('.'), segs.slice(0, 5).join('.')])
            ]);
            const baris = (det.data || []).filter(r => r.kode.split('.').length === 7);
            const aku = baris.find(r => r.kode === kode);
            if (aku) {
                h.sd = aku.sd || ''; h.uraian = String(aku.uraian || '').trim();
                const kembar = baris.filter(r => nmItem(r.uraian) === nmItem(aku.uraian)).sort((x, y) => urutKode(x.kode) - urutKode(y.kode));
                h.kembar = kembar.length || 1; h.ordinal = Math.max(0, kembar.findIndex(r => r.kode === kode));
            }
            (atas.data || []).forEach(r => { const n = r.kode.split('.').length; if (n === 3) h.lok.roNama = String(r.uraian || '').trim(); else if (n === 5) h.lok.subNama = String(r.uraian || '').trim(); });
        } catch (_) { }
        return h;
    }

    // d: {mak, jumlah, uraian, pelaksana, tglBayar, tglMulai, jenis, sd, rincian?:[{id,mak,jumlah,uraian,petunjuk?}]}
    function buatJob(d) {
        const rin = (d.rincian && d.rincian.length) ? d.rincian : [{ mak: d.mak, jumlah: d.jumlah, petunjuk: d.petunjuk, petunjukItem: d.petunjukItem }];
        const akun = akunDari(rin[0].mak);
        // Aktifitas dan KRO mengikuti MAK (mis. 4798.FAK.001.005.A.521219.01 -> 4798 / FAK); bila tak terbaca, pakai bawaan.
        const mk = String(rin[0].mak || '').split('.'), aktif = /^\d{4}$/.test(mk[0]) ? mk[0] : KONF.aktifitas, kroMak = /^[A-Za-z]{3}$/.test(mk[1] || '') && /^\d{4}$/.test(mk[0]) ? mk[1].toUpperCase() : KONF.kro;
        let sd = String(d.sd || '').toUpperCase();
        if (!sd) sd = /PNBP/i.test(rin[0].mak) ? 'PNBP' : (/\bRM\b/i.test(rin[0].mak) ? 'RM' : '');
        let tgl = String(d.tglBayar || d.tglMulai || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || tgl > hariIni() || tgl.slice(0, 4) !== hariIni().slice(0, 4)) tgl = hariIni();   // SAKTI menolak tahun transaksi yang beda dari tahun login
        const details = rin.map(r => {
            const p = r.petunjuk || {};
            return { jumlah: Math.round(Number(r.jumlah) || 0), petunjukItem: String(p.uraian || r.petunjukItem || '').trim(), ordinal: p.ordinal || 0, kembar: p.kembar || 1, lok: p.lok || null, selaluCek: akun === '521115' };
        });
        const total = details.reduce((a, x) => a + x.jumlah, 0), p1 = details[0];
        return {
            tanggal: tgl, jenis: d.jenis === 'TUP' ? 'TUP' : 'UP', sumberDana: sd || 'RM', program: PROGRAM_CD.includes(aktif) ? '015.09.CD' : KONF.program, noRegister: KONF.noRegister,
            namaWP: String(d.pelaksana || '').trim(), npwp: '', uraian: String(d.uraian || '').replace(/^\s*\(SPBy-\d+\)\s*/i, '').trim(),
            aktifitas: aktif, kro: kroMak, lokasi: KONF.lokasi, akun, jumlah: p1.jumlah, jumlahTotal: total, details,
            itemUraian: '', itemPagu: 0, petunjukItem: p1.petunjukItem, ordinal: p1.ordinal, kembar: p1.kembar, lok: p1.lok,
            interkoneksi: '', selaluCek: akun === '521115', simpanAkhir: true, bast: AKUN_BAST.includes(akun),
            potongan: (d.potongan || []).map(x => ({ akun: String(x.akun), setoran: String(x.setoran || ''), jumlah: Math.round(Number(x.jumlah) || 0) })).filter(x => /^\d{6}$/.test(x.akun) && x.jumlah > 0)
        };
    }

    // Perjalanan dinas (akun 524): data detail tidak dikirim; SAKTI mengambil dari dokumen E-Perjadin (No Dok DNP).
    function buatJobPerjadin(d) {
        const total = Math.round(Number(d.perjadin.total) || 0);
        return { perjadin: { noDok: String(d.perjadin.noDok || '').trim(), total }, tanggal: hariIni(), jenis: d.jenis === 'TUP' ? 'TUP' : 'UP', cara: d.cara === 'LS' ? 'LS' : 'UP', uraian: String(d.uraian || '').replace(/^\s*\((?:SPBy|SPM)-\d+\)\s*/i, '').trim(),
            namaWP: '', details: [], jumlahTotal: total, jumlah: total, simpanAkhir: true };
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

    async function tulisHasil(daftar, spby, opsi) {
        const n = String(spby).replace(/\D/g, ''), awalan = (opsi && opsi.awalan) || 'SPBy';
        for (const r of daftar) {
            const dasar = String(r.uraian || '').replace(/^\s*\((?:SPBy|SPM)-\d+\)\s*/i, '');
            const isi = { uraian: '(' + awalan + '-' + n + ') ' + dasar, sakti_status: 'sudah', sakti_pada: new Date().toISOString() };
            if (awalan === 'SPM') {      // LS: simpan nomor SPM dan tanggal SP2D perkiraan (hari ini + 2)
                const t = new Date(); t.setDate(t.getDate() + 2);
                isi.nomor_spm = n; isi.tgl_sp2d = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
                isi.status = 'Selesai';
            }
            if (opsi && opsi.tglBayar) { isi.tgl_bayar = opsi.tglBayar; isi.status = 'Terbayar'; }
            if (opsi && (opsi.jenis === 'UP' || opsi.jenis === 'TUP')) isi.jenis_bayar = opsi.jenis;     // penanda UP/TUP (kolom jenis_bayar)
            let { error } = await sb.from('kegiatan').update(isi).eq('id', r.id);
            if (error && isi.jenis_bayar && /jenis_bayar/i.test(error.message || '')) {      // kolom belum dibuat: tetap catat hasil SAKTI
                delete isi.jenis_bayar; ({ error } = await sb.from('kegiatan').update(isi).eq('id', r.id));
            }
            if (error) throw new Error(error.message);
        }
        if (window.kgLoadData) try { window.kgLoadData(true); } catch (_) { }
    }

    // data: {id, mak, uraian, pelaksana, tglBayar, tglMulai, jumlah, jenis}
    function kirimKegiatan(d) {
        return new Promise((selesai) => {
            const pj = !!d.perjadin;
            if (!pj && !bisaKirim(d.mak)) { alert('Perjalanan dinas (akun 524) dikirim lewat menu aksi "Kirim ke SAKTI" di halaman Kegiatan.'); return selesai({ status: 'tidak' }); }
            if (!(window.saktiAktif && window.saktiAktif())) { alert('Sesi SAKTI tidak aktif. Buka dan login SAKTI di tab lain, lalu coba lagi.'); return selesai({ status: 'tidak' }); }
            if (aktifReq) { alert('Masih ada proses SAKTI yang berjalan.'); return selesai({ status: 'tidak' }); }
            if (!pj && (d.rincian || []).some(r => akunDari(r.mak) !== akunDari(d.mak) || !bisaKirim(r.mak))) { alert('Semua detail dalam satu SPBy harus satu akun yang sama (dan bukan akun 524).'); return selesai({ status: 'tidak' }); }
            const reqId = 'r' + Date.now() + '_' + (++reqSeq), k = kotak();
            aktifReq = reqId;
            let job = pj ? buatJobPerjadin(d) : buatJob(d);
            const rincian = (d.rincian && d.rincian.length) ? d.rincian : [{ id: d.id, mak: d.mak, jumlah: d.jumlah, uraian: d.uraian }];
            (async () => {   // petunjuk pemilihan detail COA dari POK SiMAB: sumber dana, nama detail, urutan kembar, lokasi
                if (pj) return true;
                try {
                    const hint = await Promise.all(rincian.map(r => petunjukDetail(r.mak)));
                    const sds = [...new Set(hint.map(h => h.sd).filter(Boolean))];
                    if (sds.length > 1) { aktifReq = null; k.tutup(); alert('Detail dalam satu SPBy berbeda sumber dana (' + sds.join(' dan ') + '). SAKTI hanya menerima satu sumber dana per perintah bayar; pisahkan menjadi SPBy sendiri.'); selesai({ status: 'tidak' }); return false; }
                    job = buatJob(Object.assign({}, d, { sd: d.sd || sds[0] || '', rincian: rincian.map((r, i) => Object.assign({}, r, { petunjuk: hint[i] })) }));
                } catch (_) { }
                return true;
            })().then(ok => { if (ok) mulaiKirim(); });
            function mulaiKirim() {
            let batas = null;
            const akhiri = (hasil) => { clearTimeout(batas); delete dengar[reqId]; aktifReq = null; selesai(hasil); };
            const jalan = (txt) => { k.isi(`<div style="font-weight:600;margin-bottom:6px">Mencatat ke SAKTI</div><div style="color:#475569">${esc(txt)}</div><div style="margin-top:10px;font-size:12px;color:#64748b">Jangan menutup tab SAKTI sampai selesai. Kegiatan: ${esc(job.uraian.slice(0, 80))} (${job.details.length > 1 ? job.details.length + ' detail, ' : ''}Rp ${job.jumlahTotal.toLocaleString('id-ID')})</div>`); };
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
            // Supplier belum terdaftar di SAKTI: minta data, lalu ekstensi mendaftarkannya (Bendahara > Referensi > Referensi Wajib Pajak) dan merekam SPBy dari awal.
            const butuhWP = (m) => {
                const nama0 = String(m.nama || job.namaWP || '').trim();
                const inp = (kunci, label, nilai, ket) => `<label style="display:block;margin-top:8px;font-size:12px;color:#475569">${label}</label><input data-f="${kunci}" value="${esc(nilai)}" ${ket ? `placeholder="${esc(ket)}"` : ''} style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px">`;
                const x = k.isi(`<div style="font-weight:600;color:#b45309;margin-bottom:6px">Supplier belum ada di SAKTI</div>
                    <div style="color:#334155;font-size:13px">"${esc(nama0)}" belum terdaftar di Referensi Wajib Pajak / Wajib Bayar. Isi data berikut, lalu SiMAB mendaftarkannya di SAKTI dan merekam ulang perintah bayar.</div>
                    ${inp('nama', 'Nama rekanan / supplier', nama0)}
                    ${inp('npwp', 'NPWP (kosongkan bila tidak punya: dipakai ' + NPWP_DEFAULT + ')', '', NPWP_DEFAULT)}
                    ${inp('rekening', 'Nomor rekening (bila ada)', '', 'opsional')}
                    ${inp('alamat', 'Alamat (bila ada)', 'Denpasar')}
                    <div style="display:flex;gap:8px">${['provinsi:Provinsi:Bali', 'kabupaten:Kabupaten / Kota:Denpasar'].map(t => { const [a, b, c] = t.split(':'); return `<div style="flex:1">${inp(a, b, c)}</div>`; }).join('')}</div>
                    <div style="margin-top:10px">${tbl('daftar', 'Daftarkan di SAKTI dan lanjutkan')}${tbl('sendiri', 'Pilih sendiri di SAKTI')}${tbl('batal', 'Batalkan')}</div>`);
                const f = (a) => x.querySelector('[data-f=' + a + ']').value.trim();
                x.querySelector('[data-a=batal]').onclick = () => { k.tutup(); akhiri({ status: 'batal' }); };
                x.querySelector('[data-a=sendiri]').onclick = () => ragu('Pilih atau rekam sendiri Wajib Pajak "' + nama0 + '" di SAKTI.');
                x.querySelector('[data-a=daftar]').onclick = () => {
                    const npwp = f('npwp').replace(/\D/g, '');
                    if (f('npwp') && npwp.length !== 15 && npwp.length !== 16) { alert('NPWP harus 15 atau 16 digit. Kosongkan bila tidak ada.'); return; }
                    if (!f('nama') || !f('provinsi') || !f('kabupaten')) { alert('Nama, provinsi, dan kabupaten/kota wajib diisi.'); return; }
                    job.buatWP = { nama: f('nama'), npwp: npwp || NPWP_DEFAULT, rekening: f('rekening').replace(/\s+/g, ''), alamat: f('alamat'), provinsi: f('provinsi'), kabupaten: f('kabupaten') };
                    job.namaWP = job.buatWP.nama;
                    jalan('Mendaftarkan "' + job.namaWP + '" di SAKTI...'); armBatas();
                    kirimPerintah('kirim-sakti', reqId, job);
                };
            };
            const armBatas = () => { clearTimeout(batas); batas = setTimeout(() => galat('Tidak ada jawaban dari SAKTI dalam 4 menit. Periksa tab SAKTI.'), 240000); };
            dengar[reqId] = async (m) => {
                if (m.simab === 'sakti-ack') { if (!m.ok) galat(m.pesan || 'Ekstensi tidak merespons. Pastikan ekstensi aktif dan tab SAKTI sudah di-refresh.'); return; }
                armBatas();
                if (m.status === 'jalan') jalan(m.pesan || 'Memproses...');
                else if (m.status === 'butuh-wp') { clearTimeout(batas); butuhWP(m); }
                else if (m.status === 'ragu') { clearTimeout(batas); ragu(m.pesan || 'Perlu memilih detail.'); }
                else if (m.status === 'galat') { clearTimeout(batas); galat(m.pesan || 'Terjadi kesalahan.', m.log); }
                else if (m.status === 'sukses') {
                    clearTimeout(batas);
                    if (job.cara === 'LS' && !/\d/.test(String(m.spby || ''))) {
                        // nomor SPP tidak terbaca otomatis: minta diisi manual agar uraian tidak berawalan "(SPM-)" kosong
                        const x0 = k.isi(`<div style="font-weight:600;color:#b45309;margin-bottom:6px">⚠ SPP tersimpan di SAKTI, nomornya tidak terbaca</div><div style="font-size:13px">Lihat nomor SPP terbaru di daftar SAKTI (contoh 00158T), lalu isi di sini.</div><input id="sk-k-spp" placeholder="00158T" style="margin-top:8px;width:100%;box-sizing:border-box;padding:8px;border:1px solid #cbd5e1;border-radius:8px">${tbl('lanjut', 'Simpan nomor')}`);
                        const no = await new Promise(res => { x0.querySelector('[data-a=lanjut]').onclick = () => { const v = (x0.querySelector('#sk-k-spp').value || '').replace(/\D/g, ''); if (v) res(v); }; });
                        m.spby = 'SPM-' + String(parseInt(no, 10)).padStart(4, '0'); m.nomor = m.nomor || no;
                    }
                    try {
                        await waitSupabaseAuthReady();
                        await tulisHasil(rincian.map(r => ({ id: r.id, uraian: r.uraian || d.uraian })), m.spby, Object.assign({ jenis: job.cara === 'LS' ? 'LS' : job.jenis, awalan: job.cara === 'LS' ? 'SPM' : 'SPBy' }, pj && job.cara !== 'LS' ? { tglBayar: job.tanggal } : {}));
                        const x = k.isi(`<div style="font-weight:600;color:#166534;margin-bottom:6px">✅ Tercatat di SAKTI</div><div>No. Perintah Bayar: <b>${esc(m.nomor || '')}</b></div><div style="margin-top:4px">${rincian.length > 1 ? rincian.length + ' kegiatan dalam paket ini: uraian' : 'Uraian'} di SiMAB kini diawali <b>(${esc(m.spby)})</b> dan ditandai sudah di SAKTI.</div><div style="margin-top:8px;font-size:12px;color:#64748b">Potongan pajak (bila ada) diisi manual di SAKTI.</div>${tbl('tutup', 'Tutup')}`);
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
        if (!bisaKirim(d.mak)) return;   // akun 524 tidak otomatis
        if (!(window.saktiAktif && window.saktiAktif())) { info('ℹ SAKTI tidak aktif: data hanya tersimpan di SiMAB. Kirim nanti lewat menu aksi "Kirim ke SAKTI" di halaman Kegiatan.'); return; }
        info('⏳ Mencatat ke SAKTI... ikuti jendela yang muncul.');
        kirimKegiatan(d).then(r => { if (r.status === 'sukses') info('✅ Tercatat di SAKTI sebagai ' + esc(r.spby) + '.'); else if (r.status === 'galat' || r.status === 'batal') info('⚠ Belum tercatat di SAKTI. Bisa dikirim lewat menu aksi "Kirim ke SAKTI".'); });
    };

    // Baris kegiatan yang satu paket SPBy (kolom sakti_paket diisi Jarwo saat satu SPBy memuat beberapa detail).
    async function muatPaket(id) {
        try {
            await waitSupabaseAuthReady();
            const a = await sb.from('kegiatan').select('sakti_paket').eq('id', id).limit(1);
            const paket = a.data && a.data[0] && a.data[0].sakti_paket;
            if (!paket) return null;
            const r = await sb.from('kegiatan').select('id,mak,jumlah,uraian,pelaksana,tgl_bayar,tgl_mulai,sakti_status').eq('sakti_paket', paket);
            const list = (r.data || []).slice().sort((x, y) => (x.id === paket ? -1 : y.id === paket ? 1 : String(x.id).localeCompare(String(y.id))));
            return list.length > 1 ? list : null;
        } catch (_) { return null; }
    }

    // Pajak yang sering dipotong: akun, jenis setoran bawaan, dan tarif untuk hitung otomatis (dasar = harga tanpa PPN)
    const PAJAK = [
        { kode: 'ppn', nama: 'PPN', akun: '411211', setoran: '910' },
        { kode: 'pph22', nama: 'PPh 22', akun: '411122', setoran: '910', tarif: 0.015 },
        { kode: 'pph23', nama: 'PPh 23', akun: '411124', setoran: '104', tarif: 0.02 },
        { kode: 'pph21', nama: 'PPh 21', akun: '411121', setoran: '402' },
        { kode: 'dep', nama: 'Deposit', akun: '411618', setoran: '100' }
    ];
    function blokPajak(totalArg) {
        const rp = (n) => Math.round(n);
        const tot = () => Number(typeof totalArg === 'function' ? totalArg() : totalArg) || 0;
        const baris = (pj, jml) => `<div class="skp-b" style="display:flex;gap:4px;margin-top:4px;align-items:center"><input class="skp-a" list="skp-dl" value="${pj.akun}" style="width:84px;padding:4px;border:1px solid #cbd5e1;border-radius:6px" title="Akun potongan"><input class="skp-s" value="${pj.setoran}" style="width:52px;padding:4px;border:1px solid #cbd5e1;border-radius:6px" title="Jenis setoran"><input class="skp-j" type="text" inputmode="numeric" value="${jml || ''}" placeholder="jumlah" style="flex:1;min-width:0;padding:4px;border:1px solid #cbd5e1;border-radius:6px"><span style="font-size:11px;color:#64748b;width:48px">${pj.nama}</span><button type="button" class="skp-x" style="border:0;background:#e2e8f0;border-radius:6px;cursor:pointer">×</button></div>`;
        const html = `<details style="margin-top:10px"><summary style="cursor:pointer;font-size:13px;color:#0369a1">Potongan pajak (opsional)</summary>
            <div style="font-size:12px;color:#64748b;margin:6px 0">Tambah bila SPBy ini ada potongan pajak. Jumlah bisa diubah.</div>
            <label style="font-size:12px"><input type="checkbox" class="skp-inc" checked> Harga sudah termasuk PPN (dasar hitung = harga ÷ 1,11)</label>
            <div style="margin-top:4px">${PAJAK.map(pj => `<button type="button" data-pj="${pj.kode}" style="margin:2px 4px 2px 0;padding:3px 9px;border-radius:8px;border:1px solid #bae6fd;background:#f0f9ff;color:#0369a1;cursor:pointer;font-size:12px">+ ${pj.nama}</button>`).join('')}</div>
            <div class="skp-l"></div><datalist id="skp-dl">${PAJAK.map(pj => `<option value="${pj.akun}">${pj.nama}</option>`).join('')}</datalist></details>`;
        const pasang = (x) => {
            const l = x.querySelector('.skp-l');
            x.querySelectorAll('[data-pj]').forEach(b => b.onclick = () => {
                const pj = PAJAK.find(z => z.kode === b.dataset.pj), inc = x.querySelector('.skp-inc').checked, total = tot();
                let jml = 0;
                if (pj.kode === 'ppn') jml = inc ? rp(total * 11 / 111) : rp(total * 0.11);
                else if (pj.tarif) jml = rp((inc ? total / 1.11 : total) * pj.tarif);
                l.insertAdjacentHTML('beforeend', baris(pj, jml));
                const bar = l.lastElementChild; bar.querySelector('.skp-x').onclick = () => bar.remove();
            });
        };
        const baca = (x) => {
            const hasil = [];
            for (const b of x.querySelectorAll('.skp-b')) {
                const akun = b.querySelector('.skp-a').value.trim(), setoran = b.querySelector('.skp-s').value.trim(), jumlah = Number(b.querySelector('.skp-j').value.replace(/\D/g, '')) || 0;
                if (!/^\d{6}$/.test(akun) || !jumlah) return { galat: 'Potongan pajak: akun harus 6 digit dan jumlah harus terisi (baris ' + akun + ').' };
                hasil.push({ akun, setoran, jumlah });
            }
            return { potongan: hasil };
        };
        return { html, pasang, baca };
    }

    // Tombol "Kirim ke SAKTI" di halaman Kegiatan: pilih UP/TUP lalu kirim (seluruh paket bila kegiatan ini bagian dari satu SPBy multi-detail)
    window.saktiKirimDenganJenis = async function (row) {
        if (!(window.saktiAktif && window.saktiAktif())) { alert('Sesi SAKTI tidak aktif. Buka dan login SAKTI di tab lain, lalu coba lagi.'); return; }
        if (perjadin524(row.B)) { if (window.saktiKirimPerjadin) window.saktiKirimPerjadin(row); else alert('Modul perjalanan dinas belum termuat. Muat ulang halaman.'); return; }
        const paket = await muatPaket(row.A);
        if (paket && paket.some(r => r.sakti_status === 'sudah')) { alert('Sebagian kegiatan dalam paket SPBy ini sudah tercatat di SAKTI. Periksa dulu agar tidak tercatat dua kali.'); return; }
        if (paket && paket.some(r => akunDari(r.mak) !== akunDari(paket[0].mak))) { alert('Paket ini berisi akun berbeda; kirim manual.'); return; }
        const total = paket ? paket.reduce((a, r) => a + (Number(r.jumlah) || 0), 0) : (Number(row.M) || 0);
        const k = kotak(), j = pref.jenis(), pjk = blokPajak(total);
        const ket = paket ? `<div style="margin-top:6px;font-size:12px;color:#0f766e">Satu SPBy memuat ${paket.length} detail:</div><ul style="margin:2px 0 0 16px;font-size:12px;color:#475569">${paket.map(r => `<li>${esc(r.mak)} · Rp ${(Number(r.jumlah) || 0).toLocaleString('id-ID')}</li>`).join('')}</ul>` : '';
        const x = k.isi(`<div style="font-weight:600;margin-bottom:6px">Kirim ke SAKTI</div><div style="color:#475569;font-size:13px">${esc(row.C)}<br>${esc(row.D)} · Rp ${total.toLocaleString('id-ID')}</div>${ket}${pjk.html}<div style="margin-top:10px">Jenis Perintah Bayar:
            <label style="margin-left:8px"><input type="radio" name="skj" value="UP" ${j === 'UP' ? 'checked' : ''}> UP</label>
            <label style="margin-left:8px"><input type="radio" name="skj" value="TUP" ${j === 'TUP' ? 'checked' : ''}> TUP</label></div>${tbl('kirim', 'Kirim')}${tbl('batal', 'Batal')}`);
        pjk.pasang(x);
        x.querySelector('[data-a=batal]').onclick = () => k.tutup();
        x.querySelector('[data-a=kirim]').onclick = () => {
            const pb = pjk.baca(x); if (pb.galat) { alert(pb.galat); return; }
            const potongan = pb.potongan;
            const jenis = x.querySelector('input[name=skj]:checked').value; k.tutup();
            if (paket) {
                const p0 = paket[0];
                kirimKegiatan({ id: p0.id, mak: p0.mak, uraian: p0.uraian, pelaksana: p0.pelaksana, tglBayar: p0.tgl_bayar, tglMulai: p0.tgl_mulai, jumlah: total, jenis, potongan,
                    rincian: paket.map(r => ({ id: r.id, mak: r.mak, jumlah: r.jumlah, uraian: r.uraian })) });
                return;
            }
            kirimKegiatan({ id: row.A, mak: row.B, sd: (window.kgSdUntuk ? window.kgSdUntuk(row.B) : ''), uraian: row.C, pelaksana: row.D, tglBayar: row.J, tglMulai: row.G, jumlah: row.M, jenis, potongan });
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
            <p class="text-xs text-slate-500">Perjalanan dinas (akun 524) tidak dicatat otomatis: kirim lewat menu aksi "Kirim ke SAKTI" (unggah DNP dulu).</p>`;
        box.querySelector('#cs-saktiAuto').onchange = (e) => pref.setAuto(e.target.checked);
        box.querySelector('#cs-saktiJenis').onchange = (e) => pref.setJenis(e.target.value);
    };
    window.saktiBlokPajak = blokPajak;
    window.__saktiBuatJob = buatJob;
    window.__saktiKit = { kotak, tbl, esc, hariIni, akunDari, kirimKegiatan, pref };
})();
