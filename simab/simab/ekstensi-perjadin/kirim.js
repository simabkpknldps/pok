/**
 * kirim.js — tombol "Kirim ke SiMAB" di tabel Pertanggungjawaban e-Perjadin (v1.1)
 * -----------------------------------------------------------------------
 * Dimuat SEBELUM content.js (fungsi-fungsinya dipanggil content.js lewat
 * simabPasangTombolKirim). Memakai fungsi content.js: simabModal, escHtml,
 * safeSendMessage, simabGetPegawaiList, openPilihMakPopup, setStatusCell.
 *
 * Alur satu baris:
 *   1. Klik tombol -> link Nomor ST diklik otomatis; hook.js (dunia halaman)
 *      menangkap PDF-nya. Bila gagal: pengguna boleh memilih PDF dari komputer.
 *   2. PDF dibaca fungsi Jarwo (mode extract) lewat background.js.
 *   3. Popup KONFIRMASI (sama dengan kartu Surat Tugas di Jarwo): No. ST, tujuan,
 *      tanggal, MAK, pelaksana + jumlah. Pengguna memeriksa MAK dan jumlah.
 *   4. Simpan -> satu baris kegiatan per pelaksana + PDF ST ke Google Drive.
 * Tombol aktif hanya pada status "Belum Ada di SiMAB" yang punya nomor ST.
 * "Ada di SiMAB" dan "Belum ada ST" (rekam manual lewat Jarwo) -> nonaktif.
 * -----------------------------------------------------------------------
 */

let simabSedangKirim = false;

const SIMAB_BATAS_PDF = 10 * 1024 * 1024;
const SIMAB_BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];

// ---------------------------------------------------------------- tombol di sel status
function simabPasangTombolKirim(td, state) {
    td.querySelectorAll('.simab-kirim-wrap').forEach(n => n.remove());
    if (!['found', 'found-lpt', 'notfound', 'none'].includes(state)) return;

    const kode = td.dataset.stCode || '';
    const punyaST = /^ST-\d{4}\//i.test(kode);
    let aktif = false, alasan = '';
    if (state === 'notfound') {
        if (punyaST) aktif = true;
        else alasan = 'Format nomor ST tidak dikenali. Rekam manual lewat Jarwo.';
    } else if (state === 'none') {
        alasan = 'Belum ada ST. Rekam manual lewat Jarwo setelah ST terbit.';
    } else {
        alasan = 'Sudah ada di SiMAB.';
    }

    const wrap = document.createElement('div');
    wrap.className = 'simab-kirim-wrap';
    wrap.style.cssText = 'margin-top:5px;font-weight:400;';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'simab-btn-kirim';
    const terkirim = ['found', 'found-lpt'].includes(state);
    b.textContent = terkirim ? '✓ Terkirim' : '⬆ Kirim ke SiMAB';
    b.disabled = !aktif;
    b.title = aktif ? 'Ambil PDF ST dari e-Perjadin, baca dengan Jarwo, lalu konfirmasi MAK dan jumlah sebelum disimpan ke SiMAB' : alasan;
    b.style.cssText = 'padding:3px 10px;border:none;border-radius:8px;font-size:11.5px;font-weight:600;line-height:1.4;' +
        (aktif ? 'background:#1d4ed8;color:#fff;cursor:pointer;' : (terkirim ? 'background:#e2e8f0;color:#334155;cursor:default;' : 'background:#e5e7eb;color:#6b7280;cursor:not-allowed;'));
    b.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!aktif || simabSedangKirim) return;
        simabMulaiKirim(td);
    };
    wrap.appendChild(b);
    td.appendChild(wrap);
}

// ---------------------------------------------------------------- mencari link ST yang bisa diklik
function simabKandidatKlik(stCell) {
    const hasil = [];
    const tambah = (el) => { if (el && !hasil.includes(el)) hasil.push(el); };
    const cocok = (el) => ST_PATTERN.test(el.textContent || '');

    [...stCell.querySelectorAll('a')].filter(cocok).forEach(tambah);              // 1. <a> bermuatan nomor ST
    const semua = [...stCell.querySelectorAll('*')].filter(cocok);
    const dalam = semua.filter(el => !semua.some(o => o !== el && el.contains(o)));   // elemen terdalam yang memuat nomor ST
    dalam.filter(el => { try { return getComputedStyle(el).cursor === 'pointer'; } catch (e) { return false; } }).forEach(tambah);
    dalam.forEach(tambah);
    [...stCell.querySelectorAll('a[href], button, [role="button"], [role="link"]')].forEach(tambah);   // 2. ikon unduh di sebelahnya
    [...stCell.querySelectorAll('i, svg, img')].forEach(tambah);
    if (!hasil.length) tambah(stCell);
    return hasil.slice(0, 4);
}

// ---------------------------------------------------------------- byte <-> base64
function simabBufKeBase64(buf) {
    const u8 = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
}

function simabBacaFile(file) {
    return new Promise((ok, gagal) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1] || '');
        r.onerror = () => gagal(new Error('Gagal membaca file.'));
        r.readAsDataURL(file);
    });
}

// Unduh PDF dari tautan: coba dari halaman (cookie sesi e-Perjadin), lalu lewat background.
async function simabUnduhPdf(url) {
    try {
        const res = await fetch(url, { credentials: 'include' });
        if (res.ok) {
            const buf = await res.arrayBuffer();
            const kepala = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
            if (kepala.indexOf('%PDF') === 0) return { base64: simabBufKeBase64(buf), ukuran: buf.byteLength };
        }
    } catch (e) { /* lanjut ke background */ }
    const r = await new Promise(resolve => safeSendMessage({ type: 'FETCH_PDF_URL', url }, resolve));
    if (r && r.ok) return r.result;
    return null;
}

// Klik satu elemen link ST dan tunggu PDF tertangkap hook.js.
function simabAmbilPdfDariHalaman(el, batasMs, catatan) {
    return new Promise((resolve, reject) => {
        const id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        let selesai = false;
        const urlDicoba = new Set();
        const akhir = (fn, v) => {
            if (selesai) return;
            selesai = true;
            clearTimeout(tmo);
            window.removeEventListener('message', dengar);
            try { window.postMessage({ simabCmd: 'disarm', id }, '*'); } catch (e) { /* abaikan */ }
            try { el.removeAttribute('data-simab-klik'); } catch (e) { /* abaikan */ }
            fn(v);
        };
        const dengar = (e) => {
            if (e.source !== window) return;
            const m = e.data;
            if (!m || m.simabHook !== true || m.id !== id) return;
            if (m.jenis === 'catatan') { catatan.push(m.catatan); if (catatan.length > 80) catatan.shift(); }
            else if (m.jenis === 'pdf') {
                catatan.push('PDF tertangkap lewat ' + m.via + ' (' + m.ukuran + ' byte)');
                akhir(resolve, { base64: m.base64, ukuran: m.ukuran, via: m.via });
            } else if (m.jenis === 'url' && !urlDicoba.has(m.url)) {
                urlDicoba.add(m.url);
                catatan.push('mengunduh tautan ' + String(m.url).slice(0, 160));
                simabUnduhPdf(m.url).then(r => {
                    if (r) akhir(resolve, { base64: r.base64, ukuran: r.ukuran, via: m.via + '>unduh' });
                    else catatan.push('tautan itu tidak menghasilkan PDF');
                });
            }
        };
        const tmo = setTimeout(() => akhir(reject, new Error('PDF belum tertangkap')), batasMs);
        window.addEventListener('message', dengar);
        window.postMessage({ simabCmd: 'arm', id }, '*');
        el.setAttribute('data-simab-klik', id);
        window.postMessage({ simabCmd: 'klik', id }, '*');
    });
}

async function simabTangkapPdfST(stCell, catatan) {
    const kandidat = simabKandidatKlik(stCell);
    catatan.push('elemen yang dicoba diklik: ' + kandidat.map(k => k.tagName.toLowerCase() + (k.getAttribute('href') ? '[href]' : '')).join(', '));
    for (let i = 0; i < kandidat.length; i++) {
        try { return await simabAmbilPdfDariHalaman(kandidat[i], i === 0 ? 18000 : 8000, catatan); }
        catch (e) { catatan.push('percobaan ' + (i + 1) + ' tanpa hasil'); }
    }
    throw new Error('PDF ST tidak tertangkap dari halaman e-Perjadin.');
}

// ---------------------------------------------------------------- bantu tampilan
const SIMAB_INP = 'width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;';
const SIMAB_LBL = 'display:block;font-size:11px;font-weight:700;color:#64748b;margin:10px 0 4px;text-transform:uppercase;';

function simabTglIso(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ''; }

// Tanggal surat: hasil bacaan; bila kosong coba cari "12 November 2026" di teks (sama dengan Jarwo).
function simabTglDokumen(d) {
    if (simabTglIso(d.tanggal_dokumen)) return d.tanggal_dokumen;
    const m = String([d.ringkasan, d.uraian, d.nomor_dokumen].join(' ')).toLowerCase()
        .match(/(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})/);
    if (!m) return '';
    return m[3] + '-' + String(SIMAB_BULAN.indexOf(m[2]) + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
}

function simabNoUrutSt(teks) {
    const m = String(teks || '').match(/ST-(\d{1,4})\//i);
    return m ? Number(m[1]) : null;
}

function simabRp(n) { return 'Rp ' + (Number(n) || 0).toLocaleString('id-ID'); }

// ---------------------------------------------------------------- alur utama
async function simabMulaiKirim(td) {
    const stCell = td.previousElementSibling;
    const kode = td.dataset.stCode;
    if (!stCell || !kode) return;
    simabSedangKirim = true;
    const { overlay, modal } = simabModal('', '680px');
    const hidup = () => overlay.isConnected;
    const tutup = () => { simabSedangKirim = false; overlay.remove(); };
    new MutationObserver((_, ob) => { if (!overlay.isConnected) { simabSedangKirim = false; ob.disconnect(); } }).observe(document.body, { childList: true });

    const kepala = (isi) => `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="margin:0;font-size:15px;color:#0369a1;font-weight:700;">⬆ Kirim ke SiMAB <span style="color:#64748b;font-weight:600;font-size:13px;">${escHtml(kode)}</span></h3>
            <button id="simab-kx" style="border:none;background:none;font-size:18px;cursor:pointer;color:#94a3b8;">✕</button></div>${isi || ''}`;
    const pasangTutup = () => { const x = modal.querySelector('#simab-kx'); if (x) x.onclick = tutup; };
    const progres = (langkah, teks) => {
        const baris = ['Mengambil PDF ST dari e-Perjadin', 'Membaca dokumen dengan Jarwo', 'Konfirmasi MAK dan jumlah'];
        modal.innerHTML = kepala(`<div style="font-size:13px;line-height:2;">${baris.map((b, i) =>
            `<div style="color:${i < langkah ? '#15803d' : i === langkah ? '#0369a1' : '#94a3b8'};font-weight:${i === langkah ? '700' : '500'};">${i < langkah ? '✓' : i === langkah ? '⏳' : '○'} ${i + 1}. ${b}</div>`).join('')}</div>
            <div style="font-size:12px;color:#64748b;margin-top:6px;">${escHtml(teks || '')}</div>`);
        pasangTutup();
    };

    // ---- 1) PDF ----
    const catatan = [];
    let pdf = null;
    progres(0, 'Link nomor ST diklik otomatis. Mohon tunggu beberapa detik…');
    try { pdf = await simabTangkapPdfST(stCell, catatan); }
    catch (e) { catatan.push(e.message); }
    if (!hidup()) return;
    if (!pdf) {
        pdf = await simabMintaPdfManual(modal, kepala, pasangTutup, catatan, hidup);
        if (!pdf || !hidup()) { if (hidup()) tutup(); return; }
    }

    // ---- 2) baca dengan Jarwo ----
    for (;;) {
        progres(1, 'PDF ' + Math.round(pdf.ukuran / 1024) + ' KB terambil (' + pdf.via + '). Jarwo membaca isi surat, bisa sampai 1 menit…');
        const r = await new Promise(resolve => safeSendMessage({ type: 'JARWO_EXTRACT', base64: pdf.base64, hint: '' }, resolve));
        if (!hidup()) return;
        if (r && r.ok && r.draft) {
            if (r.draft.jenis !== 'surat_tugas') {
                const lagi = await simabGalat(modal, kepala, pasangTutup, `Dokumen terbaca sebagai "${r.draft.jenis || 'tidak dikenal'}", bukan Surat Tugas. Pastikan link yang diklik memang PDF Surat Tugas.`, 'Pilih PDF lain');
                if (!hidup()) return;
                if (lagi) { const p2 = await simabMintaPdfManual(modal, kepala, pasangTutup, catatan, hidup); if (!p2 || !hidup()) { if (hidup()) tutup(); return; } pdf = p2; continue; }
                tutup(); return;
            }
            simabFormKonfirmasi({ overlay, modal, kepala, pasangTutup, tutup, draft: r.draft, pdf, kode, td });
            return;
        }
        const ulang = await simabGalat(modal, kepala, pasangTutup, (r && r.error) || 'Jarwo tidak menjawab (ekstensi tidak terhubung).', 'Coba lagi');
        if (!hidup()) return;
        if (!ulang) { tutup(); return; }
    }
}

// Tampilan galat + satu tombol aksi. Resolve true bila aksi ditekan, false bila ditutup.
function simabGalat(modal, kepala, pasangTutup, pesan, tombol) {
    return new Promise(resolve => {
        modal.innerHTML = kepala(`<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:10px 12px;font-size:13px;margin-bottom:12px;">${escHtml(pesan)}</div>
            <div style="display:flex;justify-content:flex-end;gap:8px;"><button id="simab-gt" style="padding:8px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Tutup</button>
            <button id="simab-ga" style="padding:8px 16px;background:#0369a1;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">${escHtml(tombol)}</button></div>`);
        pasangTutup();
        modal.querySelector('#simab-gt').onclick = () => resolve(false);
        modal.querySelector('#simab-ga').onclick = () => resolve(true);
        const x = modal.querySelector('#simab-kx'); if (x) x.onclick = () => resolve(false);
    });
}

// PDF tidak tertangkap otomatis: pengguna memilih berkas yang diunduhnya sendiri. Resolve {base64,ukuran,via} atau null.
function simabMintaPdfManual(modal, kepala, pasangTutup, catatan, hidup, jenis) {
    const dok = jenis || 'Surat Tugas', caraAmbil = jenis ? 'buka laporannya' : 'klik nomor ST';
    return new Promise(resolve => {
        modal.innerHTML = kepala(`<div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:8px;padding:10px 12px;font-size:13px;margin-bottom:12px;line-height:1.5;">
            PDF ${dok} belum bisa diambil otomatis dari halaman e-Perjadin. Unduh PDF-nya seperti biasa (${caraAmbil}), lalu pilih berkasnya di sini. Alur selanjutnya sama.</div>
            <input id="simab-fp" type="file" accept="application/pdf,.pdf" style="${SIMAB_INP}">
            <div id="simab-fm" style="font-size:12px;color:#dc2626;margin-top:6px;min-height:16px;"></div>
            <details style="margin-top:8px;font-size:11.5px;color:#64748b;"><summary style="cursor:pointer;">Rincian teknis (kirim ke pengembang bila perlu)</summary>
              <pre id="simab-log" style="white-space:pre-wrap;word-break:break-all;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px;max-height:180px;overflow:auto;margin:6px 0;">${escHtml(catatan.join('\n') || '(tidak ada catatan)')}</pre>
              <button id="simab-lc" style="padding:4px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;font-size:11.5px;cursor:pointer;">Salin rincian</button></details>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button id="simab-fb" style="padding:8px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Batal</button></div>`);
        pasangTutup();
        const x = modal.querySelector('#simab-kx'); if (x) x.onclick = () => resolve(null);
        modal.querySelector('#simab-fb').onclick = () => resolve(null);
        modal.querySelector('#simab-lc').onclick = async (e) => {
            try { await navigator.clipboard.writeText(catatan.join('\n')); e.target.textContent = 'Tersalin'; } catch (err) { e.target.textContent = 'Gagal menyalin'; }
        };
        modal.querySelector('#simab-fp').onchange = async function () {
            const f = this.files && this.files[0];
            const pesan = modal.querySelector('#simab-fm');
            if (!f) return;
            if (!/pdf/i.test(f.type) && !/\.pdf$/i.test(f.name)) { pesan.textContent = 'Pilih berkas PDF.'; return; }
            if (f.size > SIMAB_BATAS_PDF) { pesan.textContent = 'Berkas terlalu besar (maks 10 MB).'; return; }
            try { const b64 = await simabBacaFile(f); if (hidup()) resolve({ base64: b64, ukuran: f.size, via: 'dipilih manual', nama: f.name }); }
            catch (e) { pesan.textContent = e.message; }
        };
    });
}

// ---------------------------------------------------------------- popup konfirmasi (sama dengan kartu Surat Tugas Jarwo)
async function simabFormKonfirmasi(ctx) {
    const { overlay, modal, kepala, pasangTutup, tutup, draft: d, pdf, kode } = ctx;
    const pegawai = await simabGetPegawaiList();
    if (!overlay.isConnected) return;

    const saran = (d.saran_mak || []).map(m => ({ kode: m.kode, uraian: m.uraian || '', sd: m.sd || '' }));
    const st = {
        mak: saran.length ? saran[0].kode : '',
        saran,
        rows: (d.pelaksana || []).map(p => ({ nama: p.cocok || p.nama || '', jumlah: Number(p.jumlah) || 0, cocok: !!p.cocok, hitung: p.hitung || '' })),
        force: false
    };
    if (!st.rows.length) st.rows.push({ nama: '', jumlah: 0, cocok: true, hitung: '' });

    const noPdf = simabNoUrutSt(d.nomor_dokumen), noHal = simabNoUrutSt(kode);
    const bedaNomor = noPdf != null && noHal != null && noPdf !== noHal;
    const tujuan0 = String(d.tujuan || '').split(',')[0].replace(/^\s*(kabupaten|kab\.?|kota)\s+/i, '').trim();

    modal.innerHTML = kepala(`
        <div style="font-size:12px;color:#475569;margin-bottom:4px;">${escHtml(d.ringkasan || '')}</div>
        ${bedaNomor ? `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:6px 10px;font-size:12px;margin:6px 0;">⚠ Nomor di PDF (${escHtml(d.nomor_dokumen)}) berbeda dengan nomor di e-Perjadin (${escHtml(kode)}). Pastikan PDF yang terambil benar.</div>` : ''}
        ${d.catatan ? `<div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:8px;padding:6px 10px;font-size:12px;margin:6px 0;">⚠ ${escHtml(d.catatan)}</div>` : ''}
        <label style="${SIMAB_LBL}">Uraian (No. ST)</label>
        <input id="simab-fu" type="text" value="${escHtml(kode)}" style="${SIMAB_INP}">
        <label style="${SIMAB_LBL}">Tujuan (kabupaten/kota)</label>
        <input id="simab-ft" type="text" value="${escHtml(tujuan0)}" list="simab-fTujuanList" style="${SIMAB_INP}"><datalist id="simab-fTujuanList"></datalist>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <div style="flex:1;min-width:140px;"><label style="${SIMAB_LBL}">Tgl ST</label><input id="simab-fs" type="date" value="${escHtml(simabTglDokumen(d))}" style="${SIMAB_INP}"></div>
          <div style="flex:1;min-width:140px;"><label style="${SIMAB_LBL}">Mulai</label><input id="simab-fm1" type="date" value="${escHtml(simabTglIso(d.tgl_mulai))}" style="${SIMAB_INP}"></div>
          <div style="flex:1;min-width:140px;"><label style="${SIMAB_LBL}">Selesai</label><input id="simab-fm2" type="date" value="${escHtml(simabTglIso(d.tgl_selesai))}" style="${SIMAB_INP}"></div>
        </div>
        <label style="${SIMAB_LBL}">MAK <span style="text-transform:none;font-weight:600;color:#b45309;">(periksa dulu)</span></label>
        <div id="simab-fmak"></div>
        <label style="${SIMAB_LBL}">Pelaksana dan jumlah <span style="text-transform:none;font-weight:600;color:#b45309;">(periksa dulu)</span></label>
        <div id="simab-fpel"></div>
        <button id="simab-fpt" type="button" style="margin-top:6px;padding:4px 10px;border:1px dashed #94a3b8;background:#fff;border-radius:8px;font-size:12px;cursor:pointer;color:#475569;">+ Tambah pelaksana</button>
        <datalist id="simab-fPegList"></datalist>
        ${d.uang_harian ? `<div style="font-size:11.5px;color:#0f766e;margin-top:8px;">Uang harian dihitung otomatis: ${escHtml(d.uang_harian.provinsi)}, ${escHtml(d.uang_harian.jenis)}, ${simabRp(d.uang_harian.tarif)}/hari × ${escHtml(d.uang_harian.hari)} hari (SBM ${escHtml(d.uang_harian.sumber)}). PNS 100%, PPNPN 50%.</div>` : ''}
        <div id="simab-fdup"></div>
        <div id="simab-fmsg" style="font-size:12px;min-height:16px;margin-top:8px;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
          <button id="simab-fbatal" style="padding:9px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Batal</button>
          <button id="simab-fok" style="padding:9px 16px;background:#059669;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Konfirmasi dan Simpan ke SiMAB</button>
        </div>`);
    pasangTutup();
    modal.querySelector('#simab-fbatal').onclick = tutup;
    simabFillDatalist(modal.querySelector('#simab-fPegList'), (pegawai || []).map(p => p.nama));
    safeSendMessage({ type: 'GET_KEGIATAN_FULL' }, (res) => {
        if (res && res.ok && overlay.isConnected) simabFillDatalist(modal.querySelector('#simab-fTujuanList'), simabGetUniqueTujuanList(res.result));
    });

    // ---- MAK ----
    const boxMak = modal.querySelector('#simab-fmak');
    function gambarMak() {
        const infoPilih = st.saran.find(m => m.kode === st.mak);
        boxMak.innerHTML = (st.saran.length ? st.saran.map((m, i) => `
            <label style="display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border:1px solid ${m.kode === st.mak ? '#16a34a' : '#e2e8f0'};background:${m.kode === st.mak ? '#f0fdf4' : '#fff'};border-radius:8px;margin-bottom:4px;cursor:pointer;font-size:12.5px;">
              <input type="radio" name="simab-mak" value="${i}" ${m.kode === st.mak ? 'checked' : ''} style="margin-top:2px;">
              <span><b>${escHtml(m.kode)}</b><br><span style="color:#475569;">${escHtml(m.uraian)}${m.sd ? ' (' + escHtml(m.sd) + ')' : ''}</span></span></label>`).join('')
            : '<div style="font-size:12px;color:#b45309;margin-bottom:4px;">Jarwo belum punya saran MAK untuk surat ini. Pilih manual.</div>') +
            `<button id="simab-fmp" type="button" style="padding:5px 12px;border:1px dashed #86efac;background:#f0fdf4;color:#166534;border-radius:8px;font-size:12px;cursor:pointer;">Pilih MAK lain…</button>
             <div style="font-size:12px;margin-top:6px;">${st.mak ? `MAK terpilih: <b>${escHtml(st.mak)}</b>${infoPilih ? ' — ' + escHtml(infoPilih.uraian) : ''}` : '<span style="color:#dc2626;">MAK belum dipilih</span>'}</div>`;
        boxMak.querySelectorAll('input[name="simab-mak"]').forEach(r => r.onchange = () => { st.mak = st.saran[Number(r.value)].kode; gambarMak(); });
        boxMak.querySelector('#simab-fmp').onclick = () => openPilihMakPopup((item) => {
            if (!st.saran.some(m => m.kode === item.kode)) st.saran.push({ kode: item.kode, uraian: item.uraian || '', sd: item.sd || '' });
            st.mak = item.kode;
            gambarMak();
        });
    }
    gambarMak();

    // ---- Pelaksana ----
    const boxPel = modal.querySelector('#simab-fpel');
    const jumlahTotal = () => st.rows.reduce((t, r) => t + (Number(r.jumlah) || 0), 0);
    function gambarPel() {
        boxPel.innerHTML = st.rows.map((r, i) => `
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:${r.hitung ? '0' : '6px'};">
              <input data-i="${i}" data-f="nama" list="simab-fPegList" value="${escHtml(r.nama)}" placeholder="Nama pelaksana" style="${SIMAB_INP}flex:1;min-width:0;width:auto;">
              <input data-i="${i}" data-f="jumlah" type="number" value="${Number(r.jumlah) || 0}" style="${SIMAB_INP}width:130px;text-align:right;">
              <span class="simab-tanda" title="Tidak ditemukan di daftar pegawai" style="width:18px;text-align:center;">${r.cocok ? '' : '⚠'}</span>
              <button data-x="${i}" type="button" title="Hapus pelaksana ini" style="border:none;background:none;color:#94a3b8;cursor:pointer;font-size:15px;">✕</button>
            </div>${r.hitung ? `<div style="font-size:11px;color:#64748b;margin:1px 0 6px;">${escHtml(r.hitung)}</div>` : ''}`).join('') +
            `<div style="display:flex;justify-content:space-between;border-top:1px solid #e2e8f0;margin-top:6px;padding-top:6px;font-size:13px;"><b>Total (${st.rows.filter(r => String(r.nama).trim()).length} kegiatan)</b><b id="simab-ftotal">${simabRp(jumlahTotal())}</b></div>`;
        boxPel.querySelectorAll('input[data-f]').forEach(inp => {
            inp.oninput = () => {
                const r = st.rows[Number(inp.dataset.i)];
                if (inp.dataset.f === 'nama') {
                    r.nama = inp.value;
                    r.cocok = (pegawai || []).some(p => String(p.nama).toLowerCase() === inp.value.trim().toLowerCase());
                    const tanda = inp.parentElement.querySelector('.simab-tanda');
                    if (tanda) tanda.textContent = r.cocok ? '' : '⚠';
                } else {
                    r.jumlah = Number(inp.value) || 0;
                    modal.querySelector('#simab-ftotal').textContent = simabRp(jumlahTotal());
                }
            };
        });
        boxPel.querySelectorAll('button[data-x]').forEach(b => b.onclick = () => { if (st.rows.length > 1) { st.rows.splice(Number(b.dataset.x), 1); gambarPel(); } });
    }
    gambarPel();
    modal.querySelector('#simab-fpt').onclick = () => { st.rows.push({ nama: '', jumlah: 0, cocok: true, hitung: '' }); gambarPel(); };

    // ---- Simpan ----
    const tombol = modal.querySelector('#simab-fok');
    const pesan = (html) => { modal.querySelector('#simab-fmsg').innerHTML = html; };
    tombol.onclick = () => {
        const v = (id) => modal.querySelector(id).value.trim();
        if (!st.mak) { pesan('<span style="color:#dc2626;">Pilih MAK dulu.</span>'); return; }
        if (!v('#simab-fu')) { pesan('<span style="color:#dc2626;">Uraian (No. ST) tidak boleh kosong.</span>'); return; }
        const pel = st.rows.filter(r => String(r.nama).trim());
        if (!pel.length) { pesan('<span style="color:#dc2626;">Isi minimal satu pelaksana.</span>'); return; }
        if (pel.some(r => !(Number(r.jumlah) > 0))) { pesan('<span style="color:#dc2626;">Jumlah setiap pelaksana harus lebih dari 0 (atau hapus barisnya).</span>'); return; }

        tombol.disabled = true; tombol.textContent = 'Menyimpan…';
        pesan('<span style="color:#0369a1;">Menyimpan kegiatan dan mengunggah PDF ST ke Drive…</span>');
        safeSendMessage({
            type: 'SIMPAN_ST',
            data: {
                mak: st.mak, uraian: v('#simab-fu'), tujuan: v('#simab-ft'), tglSt: v('#simab-fs'), tglMulai: v('#simab-fm1'), tglSelesai: v('#simab-fm2'),
                pelaksana: pel.map(r => ({ nama: r.nama.trim(), jumlah: Number(r.jumlah) || 0 })),
                pdfBase64: pdf.base64, fileName: pdf.nama || (kode.replace(/[\/\\]/g, '-') + '.pdf'), force: st.force
            }
        }, (res) => {
            tombol.disabled = false; tombol.textContent = st.force ? 'Tetap simpan' : 'Konfirmasi dan Simpan ke SiMAB';
            if (!res || !res.ok) { pesan(`<span style="color:#dc2626;">❌ ${escHtml((res && res.error) || 'Gagal menyimpan (ekstensi tidak terhubung).')}</span>`); return; }
            if (res.duplikat) {
                st.force = true;
                modal.querySelector('#simab-fdup').innerHTML = `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:6px 10px;font-size:12px;margin-top:8px;">⚠ Nomor ST ini sudah tercatat di ${res.duplikat.length} kegiatan (${escHtml(res.duplikat.slice(0, 3).map(x => x.pelaksana).join(', '))}${res.duplikat.length > 3 ? ', …' : ''}). Pastikan bukan duplikat. Tekan tombol sekali lagi untuk tetap menyimpan.</div>`;
                tombol.textContent = 'Tetap simpan'; pesan('');
                return;
            }
            simabSetelahTersimpan(ctx, res, st, pel, v('#simab-fu'));
        });
    };
}

function simabSetelahTersimpan(ctx, res, st, pel, uraian) {
    const { modal, kepala, pasangTutup, tutup, kode } = ctx;
    modal.innerHTML = kepala(`
        <div style="font-size:15px;font-weight:700;color:#15803d;margin:4px 0 8px;">✅ Tersimpan di SiMAB</div>
        <table style="font-size:12.5px;border-collapse:collapse;margin-bottom:6px;">
          <tr><td style="color:#64748b;padding:1px 10px 1px 0;">No. ST</td><td>${escHtml(uraian)}</td></tr>
          <tr><td style="color:#64748b;padding:1px 10px 1px 0;">MAK</td><td>${escHtml(st.mak)}</td></tr>
        </table>
        ${pel.map(r => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;"><span>${escHtml(r.nama)}</span><span>${simabRp(r.jumlah)}</span></div>`).join('')}
        <div style="display:flex;justify-content:space-between;border-top:1px solid #e2e8f0;margin-top:4px;padding-top:4px;font-size:13px;"><b>Total (${pel.length} kegiatan)</b><b>${simabRp(res.total)}</b></div>
        ${res.stOk ? '<div style="font-size:12px;color:#166534;margin-top:8px;">📎 PDF ST tersimpan di Google Drive (bisa dibuka dari uraian di halaman Kegiatan SiMAB).</div>' : ''}
        ${res.stGagal ? `<div style="font-size:12px;color:#b45309;margin-top:8px;">⚠ Kegiatan tersimpan, tetapi PDF ST belum terunggah ke Drive: ${escHtml(res.stGagal)}. Bisa diunggah ulang dari SiMAB.</div>` : ''}
        ${!res.stOk && !res.stGagal ? '<div style="font-size:12px;color:#64748b;margin-top:8px;">PDF ST tidak diunggah ke Drive karena MAK ini bukan perjalanan dinas (524111/524113).</div>' : ''}
        <div style="display:flex;justify-content:flex-end;margin-top:14px;"><button id="simab-fselesai" style="padding:9px 18px;background:#0369a1;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Selesai</button></div>`);
    pasangTutup();
    modal.querySelector('#simab-fselesai').onclick = tutup;
    // Perbarui status di tabel: semua baris ber-ST sama kini "Ada di SiMAB".
    document.querySelectorAll('.simab-status-td').forEach(t => {
        if (t.dataset.stCode === kode) setStatusCell(t, 'found');
    });
}


// =====================================================================
// v1.2 — Kirim dokumen LPT (Laporan Tersedia) ke SiMAB / Google Drive
// Tombol manual di sel status, plus otomatis begitu status kegiatan baru saja
// berubah jadi LPT karena laporannya tersedia (lihat content.js).
// =====================================================================
let simabSedangLpt = false;
const simabAntrianLpt = [];

function simabSelLaporan(td) {
    const tr = td.parentElement;
    return tr ? [...tr.children].find(c => !c.classList.contains(STATUS_TD_CLASS) && /laporan\s*tersedia/i.test(c.textContent || '')) : null;
}

function simabKandidatLaporan(sel) {
    const hasil = [];
    const tambah = (el) => { if (el && !hasil.includes(el)) hasil.push(el); };
    const cocok = (el) => /laporan\s*tersedia/i.test(el.textContent || '');
    [...sel.querySelectorAll('a')].filter(cocok).forEach(tambah);
    const semua = [...sel.querySelectorAll('*')].filter(cocok);
    semua.filter(el => !semua.some(o => o !== el && el.contains(o))).forEach(tambah);
    [...sel.querySelectorAll('a[href], button, [role="button"], [role="link"], mat-icon, i, svg')].forEach(tambah);   // ikon mata
    if (!hasil.length) tambah(sel);
    return hasil.slice(0, 5);
}

// Tutup pop up bawaan e-Perjadin yang terbuka akibat klik tadi (upaya terbaik).
function simabTutupPopupSitus() {
    try {
        const judul = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && /^\s*detail\s*laporan\s*$/i.test(e.textContent || ''));
        let el = judul, x = null;
        for (let i = 0; i < 6 && el && !x; i++, el = el.parentElement) {
            const btn = [...el.querySelectorAll('button, [role="button"], a, mat-icon, i')].filter(e => !/lihat\s*nadine/i.test(e.textContent || '') && !e.closest('#simab-toast-lpt'))
                .filter(e => { const t = (e.textContent || '').trim(); return !t || /^(x|×|✕|close|tutup)$/i.test(t); });
            if (btn.length) x = btn[btn.length - 1];
        }
        if (x) (x.closest('button, [role="button"], a') || x).click();
        ['keydown', 'keyup'].forEach(t => document.dispatchEvent(new KeyboardEvent(t, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true })));
        const bd = document.querySelector('.cdk-overlay-backdrop'); if (bd) bd.click();
    } catch (e) { /* abaikan */ }
}

function simabToast(teks, warna) {
    let t = document.getElementById('simab-toast-lpt');
    if (!t) {
        t = document.createElement('div'); t.id = 'simab-toast-lpt';
        t.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:999998;max-width:320px;padding:10px 14px;border-radius:10px;font-size:12.5px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);line-height:1.45;';
        document.body.appendChild(t);
    }
    const w = { biru: ['#eff6ff', '#bfdbfe', '#1e40af'], hijau: ['#f0fdf4', '#bbf7d0', '#166534'], merah: ['#fef2f2', '#fecaca', '#991b1b'] }[warna || 'biru'];
    t.style.background = w[0]; t.style.border = '1px solid ' + w[1]; t.style.color = w[2];
    t.textContent = teks; t.style.display = 'block';
    clearTimeout(t._tm); if (warna !== 'biru') t._tm = setTimeout(() => { t.style.display = 'none'; }, 9000);
}

// Alur situs: klik "Laporan Tersedia" -> pop up "Detail Laporan" -> tombol "Lihat Nadine" -> PDF Nota Dinas terbuka.
function simabCariTombolNadine() {
    return [...document.querySelectorAll('button, a, [role="button"]')].find(e => /lihat\s*nadine/i.test(e.textContent || '') && e.offsetParent !== null) || null;
}
function simabTunggu(fn, batasMs) {
    return new Promise(res => { const t0 = Date.now(); const iv = setInterval(() => { const v = fn(); if (v || Date.now() - t0 > batasMs) { clearInterval(iv); res(v || null); } }, 250); });
}

async function simabTangkapPdfLpt(sel, catatan) {
    const kandidat = simabKandidatLaporan(sel);
    catatan.push('elemen laporan yang dicoba: ' + kandidat.map(k => k.tagName.toLowerCase() + (k.getAttribute('href') ? '[href]' : '')).join(', '));
    let tombol = simabCariTombolNadine();
    for (let i = 0; i < kandidat.length && !tombol; i++) {
        try { kandidat[i].click(); } catch (e) { /* abaikan */ }
        tombol = await simabTunggu(simabCariTombolNadine, 5000);
        if (!tombol) catatan.push('klik laporan ' + (i + 1) + ': tombol "Lihat Nadine" belum muncul');
    }
    if (!tombol) {
        // Mungkin laporan langsung berupa PDF tanpa pop up detail.
        for (let i = 0; i < kandidat.length; i++) {
            try { return await simabAmbilPdfDariHalaman(kandidat[i], 8000, catatan); } catch (e) { catatan.push('klik langsung ' + (i + 1) + ' tanpa PDF'); }
        }
        throw new Error('Pop up "Detail Laporan" / tombol "Lihat Nadine" tidak ditemukan.');
    }
    catatan.push('tombol "Lihat Nadine" ditemukan');
    return await simabAmbilPdfDariHalaman(tombol, 30000, catatan);
}

function simabKirimKeSimabLpt(kode, pdf) {
    return new Promise(resolve => safeSendMessage({ type: 'SIMPAN_LPT', stCode: kode, base64: pdf.base64, fileName: 'LPT_' + kode.replace(/[\\\/:*?"<>|]/g, '-') + '.pdf' }, resolve));
}

function simabLptSudahTerkirim(td) {
    td.dataset.adaLptLink = '1';
    simabPasangTombolLpt(td, 'found');
}

// Satu pengiriman LPT. otomatis=true: tanpa dialog, hanya toast (gagal -> toast saja).
async function simabKirimLpt(td, otomatis) {
    const kode = td.dataset.stCode;
    const sel = simabSelLaporan(td);
    if (!kode || !sel) { if (!otomatis) simabToast('Kolom Laporan Kegiatan tidak ditemukan pada baris ini.', 'merah'); return; }
    simabSedangLpt = true;
    const catatan = [];
    let modal = null, overlay = null;
    const hidup = () => !overlay || overlay.isConnected;
    const selesai = () => { simabSedangLpt = false; if (overlay) overlay.remove(); const nxt = simabAntrianLpt.shift(); if (nxt) setTimeout(() => simabKirimLpt(nxt, true), 600); };
    if (!otomatis) {
        ({ overlay, modal } = simabModal('', '520px'));
        modal.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><h3 style="margin:0;font-size:15px;color:#0369a1;font-weight:700;">⬆ Kirim LPT <span style="color:#64748b;font-weight:600;font-size:13px;">${escHtml(kode)}</span></h3><button id="simab-kx" style="border:none;background:none;font-size:18px;cursor:pointer;color:#94a3b8;">✕</button></div><div id="simab-lp" style="font-size:13px;line-height:1.6;color:#0369a1;">⏳ Membuka laporan di e-Perjadin (Lihat Nadine) dan mengambil PDF-nya…</div>`;
        modal.querySelector('#simab-kx').onclick = () => { simabSedangLpt = false; overlay.remove(); };
    } else simabToast('Mengambil dokumen LPT ' + kode + ' otomatis…', 'biru');

    let pdf = null;
    try { pdf = await simabTangkapPdfLpt(sel, catatan); } catch (e) { catatan.push(e.message); }
    simabTutupPopupSitus();
    if (!hidup()) { simabSedangLpt = false; return; }
    if (!pdf) {
        if (otomatis) { simabToast('LPT ' + kode + ' tidak bisa diambil otomatis. Pakai tombol "Kirim LPT" pada baris itu.', 'merah'); selesai(); return; }
        const kepala = (isi) => `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><h3 style="margin:0;font-size:15px;color:#0369a1;font-weight:700;">⬆ Kirim LPT <span style="color:#64748b;font-weight:600;font-size:13px;">${escHtml(kode)}</span></h3><button id="simab-kx" style="border:none;background:none;font-size:18px;cursor:pointer;color:#94a3b8;">✕</button></div>${isi || ''}`;
        const pasangTutup = () => { const x = modal.querySelector('#simab-kx'); if (x) x.onclick = () => { simabSedangLpt = false; overlay.remove(); }; };
        pdf = await simabMintaPdfManual(modal, kepala, pasangTutup, catatan, hidup, 'LPT');
        if (!pdf || !hidup()) { selesai(); return; }
        modal.innerHTML = kepala('<div style="font-size:13px;color:#0369a1;">⏳ Mengunggah ke Drive dan menyambungkan ke SiMAB…</div>');
        pasangTutup();
    } else if (modal) modal.querySelector('#simab-lp').textContent = '⏳ PDF terambil (' + Math.round(pdf.ukuran / 1024) + ' KB). Mengunggah ke Drive dan menyambungkan ke SiMAB…';

    const r = await simabKirimKeSimabLpt(kode, pdf);
    if (r && r.ok) {
        simabLptSudahTerkirim(td);
        if (otomatis) simabToast('✓ LPT ' + kode + ' sudah masuk Drive dan tersambung ke SiMAB.', 'hijau');
        else if (hidup()) {
            modal.innerHTML = `<div style="background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;border-radius:8px;padding:12px;font-size:13px;line-height:1.6;">✓ Dokumen LPT <b>${escHtml(kode)}</b> tersimpan di Google Drive dan tersambung ke ${r.jumlah} baris kegiatan di SiMAB. Bisa dilihat di tab <b>LPT</b> saat uraian diklik.</div><div style="display:flex;justify-content:flex-end;margin-top:12px;"><button id="simab-ok" style="padding:8px 16px;background:#0369a1;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Tutup</button></div>`;
            const ovTutup = overlay;
            modal.querySelector('#simab-ok').onclick = () => { ovTutup.remove(); };
            simabSedangLpt = false; overlay = null;
            const nxt = simabAntrianLpt.shift(); if (nxt) setTimeout(() => simabKirimLpt(nxt, true), 600);
            return;
        }
    } else {
        const msg = (r && r.error) || 'Ekstensi tidak terhubung.';
        if (otomatis) simabToast('LPT ' + kode + ' gagal dikirim: ' + msg, 'merah');
        else if (hidup()) { modal.innerHTML = `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:12px;font-size:13px;line-height:1.5;">Gagal mengirim LPT: ${escHtml(msg)}</div><div style="display:flex;justify-content:flex-end;margin-top:12px;"><button id="simab-ok" style="padding:8px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Tutup</button></div>`; const ovTutup = overlay; modal.querySelector('#simab-ok').onclick = () => { ovTutup.remove(); }; simabSedangLpt = false; overlay = null; return; }
    }
    selesai();
}

// Antrian otomatis (satu per satu agar pop up situs tidak bertabrakan).
function simabAntrikanLptOtomatis(td) {
    if (simabAntrianLpt.includes(td)) return;
    if (simabSedangLpt || simabSedangKirim) simabAntrianLpt.push(td);
    else simabKirimLpt(td, true);
}

function simabPasangTombolLpt(td, state) {
    td.querySelectorAll('.simab-lpt-wrap').forEach(n => n.remove());
    if (!['found', 'found-lpt'].includes(state)) return;
    if (td.dataset.laporanTersedia !== '1' || td.dataset.kolomLpt === '0') return;
    const sudah = td.dataset.adaLptLink === '1';
    const wrap = document.createElement('div');
    wrap.className = 'simab-lpt-wrap';
    wrap.style.cssText = 'margin-top:5px;font-weight:400;';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'simab-btn-lpt';
    b.textContent = sudah ? '↻ Kirim ulang LPT' : '⬆ Kirim LPT';
    b.title = sudah ? 'Dokumen LPT sudah ada di SiMAB. Klik untuk menimpanya dengan yang terbaru.' : 'Buka laporan di e-Perjadin, ambil PDF-nya, simpan ke Google Drive dan sambungkan ke SiMAB';
    b.style.cssText = 'padding:3px 10px;border-radius:8px;font-size:11.5px;font-weight:600;line-height:1.4;cursor:pointer;' + 'border:none;background:#15803d;color:#fff;';
    b.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (simabSedangLpt || simabSedangKirim) { simabToast('Masih ada pengiriman lain yang berjalan. Coba sebentar lagi.', 'merah'); return; }
        simabKirimLpt(td, false);
    };
    wrap.appendChild(b);
    if (sudah) { const t = document.createElement('div'); t.textContent = '✓ LPT sudah di Drive'; t.style.cssText = 'display:inline-block;font-size:11px;font-weight:600;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:7px;padding:2px 8px;margin-top:5px;'; wrap.appendChild(t); }
    td.appendChild(wrap);
}
