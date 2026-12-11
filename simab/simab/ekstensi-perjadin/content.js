/**
 * content.js — jalan otomatis di https://satu.kemenkeu.go.id/perjadin2/*
 * -----------------------------------------------------------------------
 * 1. Cari kolom "NOMOR ST" di header tabel -> sisipkan kolom baru
 *    "STATUS SIMAB" tepat di sebelahnya (header + tiap baris data).
 * 2. Tiap baris: baca teks SEL "Nomor ST" itu SENDIRI (bukan scan
 *    sembarang teks di baris) —
 *      - Ada pola ST (mis. "ST-56/KNL.1401/2026") -> normalisasi jadi 4
 *        digit -> minta background.js cocokkan ke field uraian tabel
 *        kegiatan Supabase -> "Ada di SiMAB" (hijau) / "Belum Ada di
 *        SiMAB" (merah).
 *      - "Belum ada ST" / kosong -> tampilkan "Cek Manual" (oranye), TIDAK
 *        dicek ke database (memang belum ada yg bisa dicocokkan).
 * 3. SEKALIGUS baca kolom "Laporan Kegiatan" tiap baris -> kalau isinya
 *    "Laporan Tersedia" DAN kegiatan yg cocok di Supabase statusnya masih
 *    "Terlaksana", background.js OTOMATIS update tgl_lpt=hari ini &
 *    status=LPT. Kalau statusnya sudah "LPT" (atau status lain), di-skip
 *    total, tidak ada yg diubah. Baris yg barusan diupdate ditandai
 *    "Ada di SiMAB (LPT ✓)" di kolom Status SiMAB.
 * 4. Situs ini SPA — tabel bisa di-render ulang total tiap pindah tab
 *    (Belum Lengkap/Sudah Kirim/dst), jadi header & kolom dicek ULANG
 *    setiap kali DOM berubah (MutationObserver), bukan cuma sekali di awal.
 * 6. (v1.1) Tombol "Kirim ke SiMAB" per baris (kirim.js + hook.js): klik link
 *    Nomor ST -> tangkap PDF -> dibaca fungsi Jarwo -> pengguna konfirmasi
 *    MAK & jumlah -> disimpan sebagai kegiatan + PDF ke Drive.
 * 5. Kalau sesi SiMAB expired, background.js otomatis coba refresh token
 *    dulu (diam-diam) — kalau itu pun gagal, muncul banner kecil di pojok
 *    halaman minta login ulang lewat popup extension.
 * -----------------------------------------------------------------------
 */

const ST_PATTERN = /ST-(\d{1,4})\/([A-Z0-9.]+)\/(\d{4})/i;
const ID_KEGIATAN_PATTERN = /ID\s*Kegiatan\s*:?\s*([a-f0-9]{16,32})/i;
const STATUS_TH_MARK = 'simab-status-th';
const STATUS_TD_CLASS = 'simab-status-td';

function normalizeStCode(raw) {
    const m = String(raw || '').match(ST_PATTERN);
    if (!m) return null;
    const nomor = m[1].padStart(4, '0');
    return `ST-${nomor}/${m[2]}/${m[3]}`;
}

function isBelumAdaSt(text) {
    return /belum\s*ada\s*st/i.test(text || '');
}

function isLaporanTersedia(text) {
    return /laporan\s*tersedia/i.test(text || '');
}

function isExtensionContextValid() {
    try {
        return !!(chrome.runtime && chrome.runtime.id);
    } catch (e) {
        return false;
    }
}

// Bungkus chrome.runtime.sendMessage supaya kalau extension baru saja
// di-update/reload (tab ini masih pakai koneksi lama), errornya ditangkap
// dengan rapi (bukan "Uncaught Error" merah di Console) — tinggal minta
// user refresh halaman ini.
function safeSendMessage(msg, callback) {
    if (!isExtensionContextValid()) {
        showReloadBanner();
        if (callback) callback(null);
        return;
    }
    try {
        chrome.runtime.sendMessage(msg, (res) => {
            if (chrome.runtime.lastError) {
                if (/context invalidated/i.test(chrome.runtime.lastError.message || '')) {
                    showReloadBanner();
                }
                if (callback) callback(null);
                return;
            }
            if (callback) callback(res);
        });
    } catch (e) {
        if (/context invalidated/i.test(e.message || '')) showReloadBanner();
        if (callback) callback(null);
    }
}

// Salin gaya visual (padding, garis bawah, rata teks, dll) dari sel
// tetangganya (kolom Nomor ST) ke sel baru kita — supaya menyatu dgn gaya
// asli tabel, apapun CSS yg dipakai situsnya (kita tidak perlu tahu detail
// class CSS-nya, tinggal tiru komputasi akhirnya).
function copyRelevantStyle(sourceCell, targetCell) {
    const cs = window.getComputedStyle(sourceCell);
    [
        'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight',
        'borderBottomWidth', 'borderBottomStyle', 'borderBottomColor',
        'borderTopWidth', 'borderTopStyle', 'borderTopColor',
        'verticalAlign', 'textAlign', 'fontFamily', 'fontSize', 'lineHeight', 'height'
    ].forEach(prop => { targetCell.style[prop] = cs[prop]; });
}

// Cari index kolom "NOMOR ST" dari baris header sebuah tabel. Return -1 kalau
// tabel ini bukan tabel Pertanggungjawaban (tidak ada kolom itu).
function findNomorStColIndex(table) {
    const headerCells = table.querySelectorAll('thead th, thead td');
    for (let i = 0; i < headerCells.length; i++) {
        if (/nomor\s*st/i.test(headerCells[i].textContent)) return i;
    }
    return -1;
}

// Cari index kolom "LAPORAN KEGIATAN". Return -1 kalau tidak ada (tetap
// dianggap "belum tersedia" -> tidak akan pernah update LPT dari baris itu).
function findLaporanKegiatanColIndex(table) {
    const headerCells = table.querySelectorAll('thead th, thead td');
    for (let i = 0; i < headerCells.length; i++) {
        if (/laporan\s*kegiatan/i.test(headerCells[i].textContent)) return i;
    }
    return -1;
}

function ensureStatusColumn(table) {
    const colIdx = findNomorStColIndex(table);
    if (colIdx === -1) return; // bukan tabel yg kita target
    const laporanColIdx = findLaporanKegiatanColIndex(table);

    const headerRow = table.querySelector('thead tr');
    if (!headerRow) return;

    // Header: sisipkan "STATUS SIMAB" tepat setelah kolom Nomor ST, KALAU
    // belum ada (tabel SPA bisa di-render ulang total, jadi cek fresh tiap kali).
    if (!headerRow.querySelector(`.${STATUS_TH_MARK}`)) {
        const sourceTh = headerRow.children[colIdx];
        const th = document.createElement(sourceTh.tagName); // th atau td, ikut yg asli
        th.className = sourceTh.className + ' ' + STATUS_TH_MARK; // ikut class asli juga, biar makin senada
        th.textContent = 'STATUS SIMAB';
        copyRelevantStyle(sourceTh, th);
        sourceTh.after(th);
    }

    const bodyRows = table.querySelectorAll('tbody tr');
    bodyRows.forEach(tr => processRow(tr, colIdx, laporanColIdx));
}

function processRow(tr, colIdx, laporanColIdx) {
    const cells = tr.children;
    if (!cells || cells.length <= colIdx) return;

    const stCell = cells[colIdx];
    const stText = stCell.textContent || '';
    const laporanText = (laporanColIdx !== -1 && cells[laporanColIdx]) ? cells[laporanColIdx].textContent : '';
    const laporanTersedia = isLaporanTersedia(laporanText);

    // Sudah ada kolom status di baris ini? kalau sudah & isinya sama (termasuk
    // status Laporan Kegiatan-nya), skip -- hindari nge-reset ke "Memeriksa..."
    // tiap MutationObserver nembak.
    let statusTd = cells[colIdx + 1];
    const alreadyOurs = statusTd && statusTd.classList.contains(STATUS_TD_CLASS);
    const sourceKey = stText + '||' + laporanTersedia;
    if (alreadyOurs && statusTd.dataset.sourceText === sourceKey) return;

    if (!statusTd || !alreadyOurs) {
        statusTd = document.createElement(stCell.tagName);
        statusTd.className = stCell.className + ' ' + STATUS_TD_CLASS; // ikut class asli juga, biar makin senada
        copyRelevantStyle(stCell, statusTd);
        stCell.after(statusTd);
    }
    statusTd.dataset.sourceText = sourceKey;

    if (isBelumAdaSt(stText) || !stText.trim()) {
        // Belum ada Nomor ST sama sekali -> coba deteksi via "ID Kegiatan"
        // (kalau user sudah menaruh Id Kegiatan itu di field uraian Supabase
        // secara manual) -- pakai mekanisme cocok-uraian yg SAMA dgn cek ST
        // biasa, cuma "kode"-nya diganti ID Kegiatan (bukan pola ST).
        cobaFallbackIdKegiatan(tr, statusTd, laporanTersedia);
        return;
    }

    const kode = normalizeStCode(stText);
    if (!kode) {
        // ST ADA ISINYA, tapi formatnya TIDAK cocok pola standar "ST-xx/xxx/xxxx"
        // (mis. beda instansi, beda penomoran) -- JANGAN langsung "Cek Manual",
        // coba dulu fallback ID Kegiatan yg sama seperti kasus "belum ada ST".
        cobaFallbackIdKegiatan(tr, statusTd, laporanTersedia);
        return;
    }

    setStatusCell(statusTd, 'loading');
    statusTd.dataset.stCode = kode;
    statusTd.dataset.laporanTersedia = laporanTersedia ? '1' : '0';
}

// Cari pola "ID Kegiatan: xxxxxxx" di teks baris ini, buat dicocokkan ke
// field uraian Supabase (dipakai saat ST kosong ATAU ST ada tapi formatnya
// tidak dikenali). Kalau nggak ketemu sama sekali -> "Cek Manual" beneran.
function cobaFallbackIdKegiatan(tr, statusTd, laporanTersedia) {
    const idMatch = (tr.innerText || '').match(ID_KEGIATAN_PATTERN);
    if (idMatch) {
        setStatusCell(statusTd, 'loading');
        statusTd.dataset.stCode = idMatch[1];
        statusTd.dataset.laporanTersedia = laporanTersedia ? '1' : '0';
    } else {
        setStatusCell(statusTd, 'none'); // beneran nggak ada apapun yg bisa dicek
    }
}

function escHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
}

function setStatusCell(td, state, info) {
    td.style.fontWeight = '600';
    td.style.whiteSpace = 'nowrap';
    // textAlign SENGAJA tidak di-set di sini -- sudah diwarisi dari sel
    // Nomor ST lewat copyRelevantStyle(), biar rata teksnya senada sama
    // kolom lain di tabel (bukan dipaksa rata tengah).

    if (state === 'loading') {
        td.textContent = '⏳ Memeriksa...';
        td.style.color = '#0369a1';
    } else if (state === 'found') {
        td.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#16a34a;margin-right:6px;vertical-align:1px"></span><a href="#" class="simab-link-popup" style="color:#166534;font-weight:600;text-decoration:none;cursor:pointer;">Ada di SiMAB</a>${simabNomorHtml(td)}`;
        wireStatusLink(td);
    } else if (state === 'found-lpt') {
        td.innerHTML = `<a href="#" class="simab-link-popup" style="color:#0891b2;text-decoration:underline;cursor:pointer;">✓ Ada di SiMAB (LPT diupdate)</a>${simabNomorHtml(td)}`;
        wireStatusLink(td);
    } else if (state === 'notfound') {
        td.innerHTML = `<span style="color:#dc2626;">Belum Ada di SiMAB</span> <button class="simab-btn-plus" title="Rekam kegiatan ini di SiMAB" style="margin-left:4px;width:20px;height:20px;border-radius:9999px;border:none;background:#dc2626;color:white;font-weight:700;cursor:pointer;line-height:1;">+</button>`;
        wireStatusPlus(td);
    } else if (state === 'none') {
        td.innerHTML = `<span style="color:#b45309;">Cek Manual</span> <button class="simab-btn-plus" title="Rekam kegiatan ini di SiMAB" style="margin-left:4px;width:20px;height:20px;border-radius:9999px;border:none;background:#b45309;color:white;font-weight:700;cursor:pointer;line-height:1;">+</button>`;
        wireStatusPlus(td);
    } else if (state === 'error') {
        td.textContent = '⚠️ ' + (info || 'Gagal cek');
        td.style.color = '#b45309';
    }

    // v1.1: tombol "Kirim ke SiMAB" di bawah status (aktif hanya utk "Belum Ada di SiMAB"). Lihat kirim.js.
    if (typeof simabPasangTombolKirim === 'function') simabPasangTombolKirim(td, state);
    // v1.2: tombol "Kirim LPT" (hanya bila laporan sudah tersedia). Lihat kirim.js.
    if (typeof simabPasangTombolLpt === 'function') simabPasangTombolLpt(td, state);
}

// v1.2.7: nomor SPBy / SPM sebagai kotak kecil rapi di bawah status.
function simabNomorHtml(td) {
    const daftar = (td.dataset.spm || '').split('|').filter(Boolean);
    if (!daftar.length) return `<div style="display:inline-block;margin-top:5px;padding:3px 8px;border-radius:7px;background:#fff7ed;color:#9a3412;font-size:11px;font-weight:500;">Nomor SPM belum tercatat</div>`;
    return daftar.map(n => {
        const ls = /^LS \//.test(n);
        const isi = escHtml(n).replace(/^LS/, '<span style="color:#9a3412">LS</span>').replace(/ \/ /g, ' <span style="color:#64748b;font-weight:500">/</span> ');
        return `<div style="display:table;margin-top:5px;padding:3px 8px;border-radius:7px;background:#f1f5f9;color:#0f172a;font:600 11.5px ui-monospace,Menlo,Consolas,monospace;white-space:nowrap;">${isi}</div>`;
    }).join('');
}

function wireStatusLink(td) {
    const link = td.querySelector('.simab-link-popup');
    if (!link) return;
    link.onclick = (e) => {
        e.preventDefault();
        openKegiatanPopup(td.dataset.stCode || '');
    };
}

function wireStatusPlus(td) {
    const btn = td.querySelector('.simab-btn-plus');
    if (!btn) return;
    btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openKegiatanPopup('', { autoOpenTambah: true });
    };
}

// Kumpulkan semua sel yg lagi 'loading' (butuh dicek), kirim SEKALI ke
// background.js (batch), lalu update masing-masing hasilnya.
function runPendingChecks() {
    const pending = Array.from(document.querySelectorAll(`.${STATUS_TD_CLASS}`))
        .filter(td => td.dataset.stCode && td.textContent.includes('Memeriksa'));
    if (pending.length === 0) return;

    // Dedup by stCode (kalau beberapa baris kebetulan sama ST-nya), TAPI kalau
    // ada YANG SATU laporanTersedia=true, tetap kirim true (biar diupdate).
    const itemsMap = new Map();
    pending.forEach(td => {
        const kode = td.dataset.stCode;
        const laporan = td.dataset.laporanTersedia === '1';
        const existing = itemsMap.get(kode);
        itemsMap.set(kode, { stCode: kode, laporanTersedia: existing ? (existing.laporanTersedia || laporan) : laporan });
    });
    const items = Array.from(itemsMap.values());

    safeSendMessage({ type: 'CHECK_ST_CODES', items }, (res) => {
        if (!res) {
            pending.forEach(td => setStatusCell(td, 'error', 'Extension error'));
            return;
        }
        if (!res.ok) {
            const isAuthErr = /belum login|sesi/i.test(res?.error || '');
            pending.forEach(td => setStatusCell(td, 'error', isAuthErr ? 'Login dulu' : 'Gagal cek'));
            if (isAuthErr) showLoginBanner();
            return;
        }
        pending.forEach(td => {
            const info = res.result[td.dataset.stCode];
            td.dataset.adaLptLink = info && info.adaLptLink ? '1' : '0';
            td.dataset.kolomLpt = info && info.kolomLpt === false ? '0' : '1';
            td.dataset.spm = info && info.spm ? info.spm.join('|') : '';
            if (!info || !info.found) {
                setStatusCell(td, 'notfound');
            } else if (info.lptUpdated) {
                setStatusCell(td, 'found-lpt');
                // Status baru saja berubah jadi LPT karena laporan tersedia -> dokumennya ikut dikirim otomatis.
                if (td.dataset.adaLptLink !== '1' && td.dataset.kolomLpt !== '0' && typeof simabAntrikanLptOtomatis === 'function') simabAntrikanLptOtomatis(td);
            } else {
                setStatusCell(td, 'found');
            }
        });
    });
}

// ---- Banner kecil kalau perlu refresh halaman (extension baru di-update) ----
let reloadBannerShown = false;
function showReloadBanner() {
    if (reloadBannerShown || document.getElementById('simab-reload-banner')) return;
    reloadBannerShown = true;

    const banner = document.createElement('div');
    banner.id = 'simab-reload-banner';
    banner.style.cssText = `
        position: fixed; top: 12px; right: 12px; z-index: 999999;
        background: #fffbeb; border: 1px solid #fde68a; color: #92400e;
        padding: 10px 14px; border-radius: 10px; font-size: 12.5px;
        font-family: -apple-system, sans-serif; box-shadow: 0 4px 12px rgba(0,0,0,0.1);
        max-width: 280px;
    `;
    banner.innerHTML = `🔄 Extension baru saja diperbarui. Refresh halaman ini (F5) supaya SiMAB Checker jalan lagi.`;
    document.body.appendChild(banner);
}

// ---- Banner kecil kalau sesi expired & gagal auto-refresh ----
let bannerShown = false;
function showLoginBanner() {
    if (bannerShown || document.getElementById('simab-login-banner')) return;
    bannerShown = true;

    const banner = document.createElement('div');
    banner.id = 'simab-login-banner';
    banner.style.cssText = `
        position: fixed; top: 12px; right: 12px; z-index: 999999;
        background: #fef2f2; border: 1px solid #fecaca; color: #991b1b;
        padding: 10px 14px; border-radius: 10px; font-size: 12.5px;
        font-family: -apple-system, sans-serif; box-shadow: 0 4px 12px rgba(0,0,0,0.1);
        max-width: 280px;
    `;
    banner.innerHTML = `⚠️ Sesi SiMAB habis. Klik ikon extension (perisai biru) di toolbar, lalu login ulang.
        <span style="display:block; margin-top:6px; text-decoration:underline; cursor:pointer;" id="simab-banner-close">Tutup</span>`;
    document.body.appendChild(banner);
    document.getElementById('simab-banner-close').onclick = () => banner.remove();
}

// ---- Scan semua tabel di halaman ----
function scanAllTables() {
    if (!isExtensionContextValid()) {
        showReloadBanner();
        return;
    }
    document.querySelectorAll('table').forEach(ensureStatusColumn);
    runPendingChecks();
}

// Jalan otomatis begitu halaman siap.
scanAllTables();

// SPA: tabel/baris berubah pas pindah tab, search, ganti halaman, dst.
const observer = new MutationObserver(() => {
    clearTimeout(window.__simabScanDebounce);
    window.__simabScanDebounce = setTimeout(scanAllTables, 350);
});
observer.observe(document.body, { childList: true, subtree: true });

// =========================================================================
// POPUP MINI KEGIATAN SiMAB — versi sederhana dari popup Search Global web:
// search + ringkasan jumlah + Tambah Kegiatan + Aksi (Ubah/Pelaksana/Detil/
// Lihat Dokumen -- lihat saja, TANPA upload).
// =========================================================================

function simabModal(innerHtml, maxWidth) {
    const overlay = document.createElement('div');
    overlay.style.cssText = `position:fixed;inset:0;background:rgba(15,23,42,0.55);z-index:999997;display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;`;
    const modal = document.createElement('div');
    modal.style.cssText = `background:white;border-radius:14px;max-width:${maxWidth || '900px'};width:100%;max-height:88vh;overflow-y:auto;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,0.3);`;
    modal.innerHTML = innerHtml;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    return { overlay, modal };
}

let simabPegawaiListCache = null;
async function simabGetPegawaiList() {
    if (simabPegawaiListCache) return simabPegawaiListCache;
    const res = await new Promise(resolve => safeSendMessage({ type: 'GET_PEGAWAI_LIST' }, resolve));
    simabPegawaiListCache = (res && res.ok) ? res.result : [];
    return simabPegawaiListCache;
}

// Daftar Tujuan diambil dari histori kegiatan yg SUDAH ADA di database
// (nilai unik kolom tujuan) -- tidak perlu tabel/fetch terpisah.
function simabGetUniqueTujuanList(allKegiatanRows) {
    const set = new Set();
    (allKegiatanRows || []).forEach(r => {
        const t = String(r.tujuan || '').trim();
        if (t) set.add(t);
    });
    return Array.from(set).sort();
}

// Isi <datalist> dgn daftar opsi (dipakai bareng utk Tujuan & Pegawai).
function simabFillDatalist(datalistEl, values) {
    if (!datalistEl) return;
    datalistEl.innerHTML = values.map(v => `<option value="${escHtml(v)}"></option>`).join('');
}

function simabFormatRp(v) {
    return 'Rp ' + Number(v || 0).toLocaleString('id-ID');
}

function simabStatusBadgeStyle(status) {
    const map = {
        'Rekam Data': 'background:#f1f5f9;color:#475569;',
        'Terlaksana': 'background:#fef3c7;color:#92400e;',
        'LPT': 'background:#e0e7ff;color:#3730a3;',
        'Terbayar': 'background:#dbeafe;color:#1e40af;',
        'Selesai': 'background:#dcfce7;color:#166534;'
    };
    return map[status] || 'background:#f1f5f9;color:#475569;';
}

// ---- POPUP UTAMA: Search + List + Tambah Kegiatan ----
async function openKegiatanPopup(prefilledSearch, opts) {
    const { overlay, modal } = simabModal(`
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h2 style="margin:0;font-size:16px;color:#0369a1;font-weight:700;">🔍 Kegiatan SiMAB</h2>
            <button id="simab-modalClose" style="border:none;background:none;font-size:22px;cursor:pointer;color:#94a3b8;line-height:1;">&times;</button>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center;">
            <input id="simab-searchBox" type="text" placeholder="Cari uraian / pelaksana / tujuan..." style="flex:1;min-width:220px;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;box-sizing:border-box;">
            <button id="simab-btnSearch" style="padding:9px 16px;background:#0369a1;color:white;border:none;border-radius:8px;font-size:13px;cursor:pointer;font-weight:600;">Cari</button>
            <div style="padding:9px 14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:12.5px;color:#15803d;font-weight:700;white-space:nowrap;">
                Total: <span id="simab-totalJumlah">Rp 0</span>
            </div>
            <button id="simab-btnTambah" style="padding:9px 16px;background:#059669;color:white;border:none;border-radius:8px;font-size:13px;cursor:pointer;font-weight:600;white-space:nowrap;">+ Tambah Kegiatan</button>
        </div>
        <div style="overflow-x:auto;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="max-height:50vh;overflow-y:auto;">
                <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                    <thead style="background:#f8fafc;position:sticky;top:0;z-index:1;">
                        <tr>
                            <th style="padding:9px 10px;text-align:left;color:#64748b;">Uraian</th>
                            <th style="padding:9px 10px;text-align:left;color:#64748b;">Pelaksana</th>
                            <th style="padding:9px 10px;text-align:left;color:#64748b;">Tujuan</th>
                            <th style="padding:9px 10px;text-align:right;color:#64748b;">Jumlah</th>
                            <th style="padding:9px 10px;text-align:center;color:#64748b;">Status</th>
                            <th style="padding:9px 10px;text-align:center;color:#64748b;">Aksi</th>
                        </tr>
                    </thead>
                    <tbody id="simab-resultBody"></tbody>
                </table>
            </div>
        </div>
        <p id="simab-resultHint" style="font-size:11.5px;color:#94a3b8;margin:8px 2px 0;"></p>
    `, '920px');

    modal.querySelector('#simab-modalClose').onclick = () => overlay.remove();

    let allRows = [];
    async function loadData() {
        modal.querySelector('#simab-resultBody').innerHTML = `<tr><td colspan="6" style="padding:20px;text-align:center;color:#94a3b8;">Memuat...</td></tr>`;
        const res = await new Promise(resolve => safeSendMessage({ type: 'GET_KEGIATAN_FULL' }, resolve));
        if (!res || !res.ok) {
            modal.querySelector('#simab-resultBody').innerHTML = `<tr><td colspan="6" style="padding:20px;text-align:center;color:#dc2626;">❌ Gagal memuat data: ${escHtml(res?.error || 'Tidak diketahui')}</td></tr>`;
            return;
        }
        allRows = res.result;
        renderList();
    }

    function renderList() {
        const q = modal.querySelector('#simab-searchBox').value.trim().toLowerCase();
        const filtered = q
            ? allRows.filter(r =>
                String(r.uraian || '').toLowerCase().includes(q) ||
                String(r.pelaksana || '').toLowerCase().includes(q) ||
                String(r.tujuan || '').toLowerCase().includes(q))
            : allRows;

        const total = filtered.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
        modal.querySelector('#simab-totalJumlah').textContent = simabFormatRp(total);

        const MAX_SHOW = 100;
        const shown = filtered.slice(0, MAX_SHOW);
        const hint = modal.querySelector('#simab-resultHint');
        hint.textContent = filtered.length > shown.length
            ? `Menampilkan ${shown.length} dari ${filtered.length} hasil. Persempit pencarian kalau belum ketemu.`
            : `${shown.length} hasil.`;

        const tbody = modal.querySelector('#simab-resultBody');
        if (shown.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding:20px;text-align:center;color:#94a3b8;">Tidak ada data.</td></tr>`;
            return;
        }
        tbody.innerHTML = shown.map(r => `
            <tr style="border-top:1px solid #f1f5f9;" data-id="${escHtml(r.id)}">
                <td style="padding:8px 10px;max-width:220px;">${escHtml(r.uraian)}</td>
                <td style="padding:8px 10px;">${escHtml(r.pelaksana)}</td>
                <td style="padding:8px 10px;">${escHtml(r.tujuan)}</td>
                <td style="padding:8px 10px;text-align:right;white-space:nowrap;">${Number(r.jumlah || 0).toLocaleString('id-ID')}</td>
                <td style="padding:8px 10px;text-align:center;"><span style="padding:2px 9px;border-radius:9999px;font-size:11px;font-weight:600;${simabStatusBadgeStyle(r.status)}">${escHtml(r.status)}</span></td>
                <td style="padding:8px 10px;text-align:center;white-space:nowrap;">
                    <button class="simab-act-ubah" title="Ubah" style="border:none;background:none;cursor:pointer;font-size:15px;padding:2px 4px;">✏️</button>
                    <button class="simab-act-pelaksana" title="Pelaksana" style="border:none;background:none;cursor:pointer;font-size:15px;padding:2px 4px;">👥</button>
                    <button class="simab-act-detil" title="Detil" style="border:none;background:none;cursor:pointer;font-size:15px;padding:2px 4px;">ℹ️</button>
                    <button class="simab-act-dok" title="Lihat Dokumen" style="border:none;background:none;cursor:${r.dokumen_link ? 'pointer' : 'not-allowed'};font-size:15px;padding:2px 4px;opacity:${r.dokumen_link ? '1' : '0.3'};">📄</button>
                </td>
            </tr>
        `).join('');

        tbody.querySelectorAll('tr').forEach(tr => {
            const row = shown.find(r => r.id === tr.dataset.id);
            tr.querySelector('.simab-act-ubah').onclick = () => openUbahPopup(row, loadData);
            tr.querySelector('.simab-act-pelaksana').onclick = () => openPelaksanaPopup(row, loadData);
            tr.querySelector('.simab-act-detil').onclick = () => openDetilPopup(row);
            const dokBtn = tr.querySelector('.simab-act-dok');
            if (row.dokumen_link) dokBtn.onclick = () => window.open(row.dokumen_link, '_blank');
        });
    }

    modal.querySelector('#simab-btnSearch').onclick = renderList;
    modal.querySelector('#simab-searchBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') renderList(); });
    modal.querySelector('#simab-btnTambah').onclick = () => openTambahKegiatanPopup(loadData);

    const searchInitial = (prefilledSearch || '').trim();
    if (searchInitial) modal.querySelector('#simab-searchBox').value = searchInitial;

    await loadData();

    if (opts && opts.autoOpenTambah) {
        openTambahKegiatanPopup(loadData);
    }
}

// ---- SUB-POPUP: Detil (baca saja) ----
function openDetilPopup(row) {
    const baris = (label, value) => `
        <div style="display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px;">
            <span style="color:#94a3b8;white-space:nowrap;">${label}</span>
            <span style="font-weight:600;color:#1e293b;text-align:right;word-break:break-word;">${value || '-'}</span>
        </div>`;
    const { overlay, modal } = simabModal(`
        <h3 style="margin:0 0 10px;font-size:15px;color:#0369a1;font-weight:700;">Detil Kegiatan</h3>
        <div>
            ${baris('ID Kegiatan', escHtml(row.id))}
            ${baris('MAK', escHtml(row.mak))}
            ${baris('Uraian / No ST', escHtml(row.uraian))}
            ${baris('Pelaksana Tugas', escHtml(row.pelaksana))}
            ${baris('Tujuan', escHtml(row.tujuan))}
            ${baris('Tgl ST', escHtml(row.tgl_st))}
            ${baris('Tgl Mulai', escHtml(row.tgl_mulai))}
            ${baris('Tgl Selesai', escHtml(row.tgl_selesai))}
            ${baris('Tgl LPT', escHtml(row.tgl_lpt))}
            ${baris('Tgl Bayar', escHtml(row.tgl_bayar))}
            ${baris('Jumlah', simabFormatRp(row.jumlah))}
            ${baris('User', escHtml(row.user))}
            ${baris('Status', escHtml(row.status))}
            ${baris('Tgl SP2D', escHtml(row.tgl_sp2d))}
            ${baris('Nomor SPM', escHtml(row.nomor_spm))}
        </div>
        <button id="simab-detilClose" style="width:100%;margin-top:14px;padding:10px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Tutup</button>
    `, '460px');
    modal.querySelector('#simab-detilClose').onclick = () => overlay.remove();
}

// ---- SUB-POPUP: Ubah ----
function openUbahPopup(row, onSaved) {
    const { overlay, modal } = simabModal(`
        <h3 style="margin:0 0 12px;font-size:15px;color:#0369a1;font-weight:700;">Ubah Kegiatan</h3>
        <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Uraian / No ST</label>
                <input id="simab-ubUraian" type="text" value="${escHtml(row.uraian)}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
            </div>
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Pelaksana Tugas</label>
                <input id="simab-ubPelaksana" type="text" list="simab-pegawaiOptions" value="${escHtml(row.pelaksana)}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
            </div>
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Tujuan</label>
                <input id="simab-ubTujuan" type="text" list="simab-tujuanOptions" value="${escHtml(row.tujuan)}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
            </div>
            <div style="display:flex;gap:10px;">
                <div style="flex:1;">
                    <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Tgl ST</label>
                    <input id="simab-ubTglSt" type="date" value="${row.tgl_st || ''}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
                </div>
                <div style="flex:1;">
                    <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Jumlah</label>
                    <input id="simab-ubJumlah" type="text" value="${Number(row.jumlah || 0).toLocaleString('id-ID')}" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;text-align:right;">
                </div>
            </div>
        </div>
        <datalist id="simab-tujuanOptions"></datalist>
        <datalist id="simab-pegawaiOptions"></datalist>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
            <button id="simab-ubCancel" style="padding:9px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Batal</button>
            <button id="simab-ubSave" style="padding:9px 16px;background:#0369a1;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Simpan</button>
        </div>
        <div id="simab-ubMsg" style="font-size:11.5px;text-align:center;margin-top:8px;min-height:16px;"></div>
    `, '440px');

    // Isi saran Tujuan (dari histori kegiatan yg sudah dimuat) & Pegawai (dari tabel pegawai).
    safeSendMessage({ type: 'GET_KEGIATAN_FULL' }, (res) => {
        if (res && res.ok) simabFillDatalist(modal.querySelector('#simab-tujuanOptions'), simabGetUniqueTujuanList(res.result));
    });
    simabGetPegawaiList().then(list => {
        simabFillDatalist(modal.querySelector('#simab-pegawaiOptions'), list.map(p => p.nama));
    });

    modal.querySelector('#simab-ubJumlah').addEventListener('input', function () {
        const angka = this.value.replace(/\D/g, '');
        this.value = angka ? Number(angka).toLocaleString('id-ID') : '';
    });

    modal.querySelector('#simab-ubCancel').onclick = () => overlay.remove();
    modal.querySelector('#simab-ubSave').onclick = function () {
        const btn = this;
        const data = {
            uraian: modal.querySelector('#simab-ubUraian').value.trim(),
            pelaksana: modal.querySelector('#simab-ubPelaksana').value.trim(),
            tujuan: modal.querySelector('#simab-ubTujuan').value.trim(),
            tglSt: modal.querySelector('#simab-ubTglSt').value,
            jumlah: modal.querySelector('#simab-ubJumlah').value.replace(/\D/g, '')
        };
        if (!data.uraian) { alert('Uraian tidak boleh kosong.'); return; }

        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        safeSendMessage({ type: 'UPDATE_KEGIATAN', id: row.id, data }, (res) => {
            if (res && res.ok) {
                overlay.remove();
                if (onSaved) onSaved();
            } else {
                modal.querySelector('#simab-ubMsg').innerHTML = `<span style="color:#dc2626;">❌ ${escHtml(res?.error || 'Gagal menyimpan.')}</span>`;
                btn.disabled = false;
                btn.textContent = 'Simpan';
            }
        });
    };
}

// ---- SUB-POPUP: Pelaksana (tambah/ubah/hapus baris pelaksana) ----
function openPelaksanaPopup(row, onSaved) {
    let pelaksanaList = [{ nama: row.pelaksana || '', jumlah: row.jumlah || 0, tglMulai: row.tgl_mulai || '', tglSelesai: row.tgl_selesai || '' }];

    const { overlay, modal } = simabModal(`
        <h3 style="margin:0 0 4px;font-size:15px;color:#0369a1;font-weight:700;">Pelaksana Kegiatan</h3>
        <p style="font-size:12px;color:#94a3b8;margin:0 0 12px;">${escHtml(row.uraian)}</p>
        <div id="simab-plList"></div>
        <button id="simab-plAdd" style="margin-top:6px;padding:7px 14px;background:#f0f9ff;color:#0369a1;border:1px dashed #7dd3fc;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;">+ Tambah Pelaksana</button>
        <datalist id="simab-plPegawaiOptions"></datalist>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
            <button id="simab-plCancel" style="padding:9px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Batal</button>
            <button id="simab-plSave" style="padding:9px 16px;background:#0369a1;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Simpan</button>
        </div>
        <div id="simab-plMsg" style="font-size:11.5px;text-align:center;margin-top:8px;min-height:16px;"></div>
    `, '520px');

    simabGetPegawaiList().then(list => {
        simabFillDatalist(modal.querySelector('#simab-plPegawaiOptions'), list.map(p => p.nama));
    });

    function renderPlList() {
        const listEl = modal.querySelector('#simab-plList');
        listEl.innerHTML = pelaksanaList.map((p, idx) => `
            <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;margin-bottom:8px;position:relative;">
                ${pelaksanaList.length > 1 ? `<button class="simab-plRemove" data-idx="${idx}" style="position:absolute;top:8px;right:8px;border:none;background:none;color:#dc2626;cursor:pointer;font-size:14px;">✕</button>` : ''}
                <label style="display:block;font-size:10.5px;font-weight:700;color:#64748b;margin-bottom:3px;text-transform:uppercase;">Nama Pelaksana</label>
                <input class="simab-plNama" data-idx="${idx}" type="text" list="simab-plPegawaiOptions" value="${escHtml(p.nama)}" style="width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;margin-bottom:6px;">
                <div style="display:flex;gap:8px;">
                    <div style="flex:1;">
                        <label style="display:block;font-size:10.5px;font-weight:700;color:#64748b;margin-bottom:3px;text-transform:uppercase;">Tgl Mulai</label>
                        <input class="simab-plTglMulai" data-idx="${idx}" type="date" value="${p.tglMulai || ''}" style="width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;">
                    </div>
                    <div style="flex:1;">
                        <label style="display:block;font-size:10.5px;font-weight:700;color:#64748b;margin-bottom:3px;text-transform:uppercase;">Tgl Selesai</label>
                        <input class="simab-plTglSelesai" data-idx="${idx}" type="date" value="${p.tglSelesai || ''}" style="width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;">
                    </div>
                    <div style="flex:1;">
                        <label style="display:block;font-size:10.5px;font-weight:700;color:#64748b;margin-bottom:3px;text-transform:uppercase;">Jumlah</label>
                        <input class="simab-plJumlah" data-idx="${idx}" type="text" value="${Number(p.jumlah || 0).toLocaleString('id-ID')}" style="width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;text-align:right;">
                    </div>
                </div>
            </div>
        `).join('');

        listEl.querySelectorAll('.simab-plNama').forEach(el => el.oninput = () => { pelaksanaList[el.dataset.idx].nama = el.value; });
        listEl.querySelectorAll('.simab-plTglMulai').forEach(el => el.oninput = () => { pelaksanaList[el.dataset.idx].tglMulai = el.value; });
        listEl.querySelectorAll('.simab-plTglSelesai').forEach(el => el.oninput = () => { pelaksanaList[el.dataset.idx].tglSelesai = el.value; });
        listEl.querySelectorAll('.simab-plJumlah').forEach(el => el.oninput = function () {
            const angka = this.value.replace(/\D/g, '');
            this.value = angka ? Number(angka).toLocaleString('id-ID') : '';
            pelaksanaList[this.dataset.idx].jumlah = angka;
        });
        listEl.querySelectorAll('.simab-plRemove').forEach(el => el.onclick = () => {
            pelaksanaList.splice(Number(el.dataset.idx), 1);
            renderPlList();
        });
    }
    renderPlList();

    modal.querySelector('#simab-plAdd').onclick = () => {
        pelaksanaList.push({ nama: '', jumlah: 0, tglMulai: '', tglSelesai: '' });
        renderPlList();
    };

    modal.querySelector('#simab-plCancel').onclick = () => overlay.remove();
    modal.querySelector('#simab-plSave').onclick = function () {
        const btn = this;
        const valid = pelaksanaList.filter(p => p.nama.trim());
        if (valid.length === 0) { alert('Minimal 1 pelaksana harus diisi namanya.'); return; }

        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        safeSendMessage({
            type: 'SAVE_PELAKSANA',
            idLama: row.id, mak: row.mak, uraian: row.uraian, tujuan: row.tujuan, tglSt: row.tgl_st,
            namaUser: row.user, pelaksanaList: valid
        }, (res) => {
            if (res && res.ok) {
                overlay.remove();
                if (onSaved) onSaved();
            } else {
                modal.querySelector('#simab-plMsg').innerHTML = `<span style="color:#dc2626;">❌ ${escHtml(res?.error || 'Gagal menyimpan.')}</span>`;
                btn.disabled = false;
                btn.textContent = 'Simpan';
            }
        });
    };
}

// ---- SUB-POPUP: Tambah Kegiatan (dgn Pilih MAK) ----
function openTambahKegiatanPopup(onSaved) {
    let makTerpilih = null;

    const { overlay, modal } = simabModal(`
        <h3 style="margin:0 0 12px;font-size:15px;color:#059669;font-weight:700;">+ Tambah Kegiatan Baru</h3>
        <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">MAK</label>
                <button id="simab-tkPilihMak" style="width:100%;text-align:left;padding:9px 12px;border:1px dashed #86efac;border-radius:8px;font-size:13px;background:#f0fdf4;color:#166534;cursor:pointer;">Klik utk pilih kode MAK...</button>
            </div>
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Uraian / No ST</label>
                <input id="simab-tkUraian" type="text" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
            </div>
            <div>
                <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Tujuan</label>
                <input id="simab-tkTujuan" type="text" list="simab-tkTujuanOptions" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
            </div>
            <div style="display:flex;gap:10px;">
                <div style="flex:1;">
                    <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Tgl ST</label>
                    <input id="simab-tkTglSt" type="date" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">
                </div>
                <div style="flex:1;">
                    <label style="display:block;font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;text-transform:uppercase;">Estimasi Jumlah</label>
                    <input id="simab-tkJumlah" type="text" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;text-align:right;">
                </div>
            </div>
        </div>
        <datalist id="simab-tkTujuanOptions"></datalist>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
            <button id="simab-tkCancel" style="padding:9px 16px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Batal</button>
            <button id="simab-tkSave" style="padding:9px 16px;background:#059669;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Simpan</button>
        </div>
        <div id="simab-tkMsg" style="font-size:11.5px;text-align:center;margin-top:8px;min-height:16px;"></div>
    `, '440px');

    safeSendMessage({ type: 'GET_KEGIATAN_FULL' }, (res) => {
        if (res && res.ok) simabFillDatalist(modal.querySelector('#simab-tkTujuanOptions'), simabGetUniqueTujuanList(res.result));
    });

    modal.querySelector('#simab-tkJumlah').addEventListener('input', function () {
        const angka = this.value.replace(/\D/g, '');
        this.value = angka ? Number(angka).toLocaleString('id-ID') : '';
    });

    modal.querySelector('#simab-tkPilihMak').onclick = () => {
        openPilihMakPopup((item) => {
            makTerpilih = item;
            modal.querySelector('#simab-tkPilihMak').textContent = `${item.kode} — ${item.uraian}`;
            modal.querySelector('#simab-tkPilihMak').style.color = '#166534';
            modal.querySelector('#simab-tkPilihMak').style.fontWeight = '600';
        });
    };

    modal.querySelector('#simab-tkCancel').onclick = () => overlay.remove();
    modal.querySelector('#simab-tkSave').onclick = function () {
        const btn = this;
        if (!makTerpilih) { alert('Pilih MAK dulu.'); return; }
        const uraian = modal.querySelector('#simab-tkUraian').value.trim();
        if (!uraian) { alert('Uraian tidak boleh kosong.'); return; }

        const data = {
            mak: makTerpilih.kode,
            uraian,
            tujuan: modal.querySelector('#simab-tkTujuan').value.trim(),
            tglSt: modal.querySelector('#simab-tkTglSt').value,
            jumlah: modal.querySelector('#simab-tkJumlah').value.replace(/\D/g, ''),
            namaUser: 'SiMAB Checker Extension'
        };

        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        safeSendMessage({ type: 'INSERT_KEGIATAN', data }, (res) => {
            if (res && res.ok) {
                overlay.remove();
                if (onSaved) onSaved();
            } else {
                modal.querySelector('#simab-tkMsg').innerHTML = `<span style="color:#dc2626;">❌ ${escHtml(res?.error || 'Gagal menyimpan.')}</span>`;
                btn.disabled = false;
                btn.textContent = 'Simpan';
            }
        });
    };
}

// ---- SUB-POPUP: Pilih MAK (search sederhana dari tabel pok) ----
// Sama pola warna dgn POK_SEKSI_COLORS di web SiMAB — biar konsisten.
const SIMAB_SEKSI_COLOR = {
    'PN': 'background:#e0f2fe;color:#0369a1;',
    'HI': 'background:#f3e8ff;color:#7e22ce;',
    'KI': 'background:#fef3c7;color:#92400e;',
    'Lelang': 'background:#ffe4e6;color:#be123c;',
    'Penilaian': 'background:#dcfce7;color:#15803d;',
    'PKN': 'background:#e0e7ff;color:#3730a3;',
    'Umum': 'background:#f1f5f9;color:#475569;'
};
function simabSeksiColor(seksi) {
    return SIMAB_SEKSI_COLOR[seksi] || 'background:#f1f5f9;color:#475569;';
}

function openPilihMakPopup(onPick) {
    const { overlay, modal } = simabModal(`
        <h3 style="margin:0 0 10px;font-size:15px;color:#0369a1;font-weight:700;">Pilih Kode MAK</h3>
        <input id="simab-makSearch" type="text" placeholder="Cari kode / uraian... (kosongkan utk lihat per Seksi)" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;margin-bottom:10px;">
        <div id="simab-makList" style="max-height:50vh;overflow-y:auto;"></div>
        <button id="simab-makClose" style="width:100%;margin-top:12px;padding:9px;background:#e2e8f0;color:#475569;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">Tutup</button>
    `, '520px');

    modal.querySelector('#simab-makClose').onclick = () => overlay.remove();

    let allPok = [];
    const expandedSeksi = new Set();
    const expandedCodes = new Set(); // key: "<seksi>::<kode>"

    async function loadPok() {
        modal.querySelector('#simab-makList').innerHTML = `<div style="padding:16px;text-align:center;color:#94a3b8;font-size:13px;">Memuat...</div>`;
        const res = await new Promise(resolve => safeSendMessage({ type: 'GET_POK_LIST' }, resolve));
        if (!res || !res.ok) {
            modal.querySelector('#simab-makList').innerHTML = `<div style="padding:16px;text-align:center;color:#dc2626;font-size:13px;">Gagal memuat.</div>`;
            return;
        }
        allPok = res.result;
        renderMakView();
    }

    // Baris paling detail (leaf) -- SATU-SATUNYA yg punya tombol "Pilih".
    function leafItemRow(p, indentPx) {
        return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;padding-left:${10 + (indentPx || 0)}px;border-bottom:1px solid #f1f5f9;">
                <div style="min-width:0;flex:1;">
                    <div style="font-family:monospace;color:#94a3b8;font-size:10.5px;">${escHtml(p.kode)}</div>
                    <div style="color:#1e293b;font-size:12.5px;">${escHtml(p.uraian)}</div>
                </div>
                <button class="simab-makPilihBtn" data-kode="${escHtml(p.kode)}" style="flex-shrink:0;padding:6px 14px;background:#0369a1;color:white;border:none;border-radius:6px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;">Pilih ✓</button>
            </div>`;
    }

    // Baris kelompok (bukan leaf) -- CUMA label + panah, TANPA tombol Pilih,
    // tap buat expand/collapse ke level berikutnya.
    function parentItemRow(p, seksi, depth, indentPx, isOpen, hasChildren) {
        return `
            <div class="simab-parentRow" data-seksi="${escHtml(seksi)}" data-kode="${escHtml(p.kode)}"
                style="padding:8px 10px;padding-left:${10 + (indentPx || 0)}px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:${depth <= 2 ? '13px' : '12.5px'};font-weight:${depth <= 2 ? '700' : '600'};color:#334155;background:${depth <= 2 ? '#f8fafc' : '#f0f9ff'};">
                ${hasChildren ? (isOpen ? '▾' : '▸') : '·'} ${escHtml(p.uraian)}
            </div>`;
    }

    function wirePilihButtons(container) {
        container.querySelectorAll('.simab-makPilihBtn').forEach(btn => {
            btn.onclick = () => {
                const item = allPok.find(p => p.kode === btn.dataset.kode);
                if (item) { onPick(item); overlay.remove(); }
            };
        });
    }

    function renderMakView() {
        const q = modal.querySelector('#simab-makSearch').value.trim().toLowerCase();
        const listEl = modal.querySelector('#simab-makList');

        if (q) {
            // Ada kata kunci -> tampil DATAR, HANYA baris leaf (kode paling
            // panjang) yg cocok -- baris kelompok tidak relevan buat dicari.
            const leafOnly = allPok.filter(p => String(p.kode).length > 27);
            const filtered = leafOnly.filter(p => String(p.kode).toLowerCase().includes(q) || String(p.uraian).toLowerCase().includes(q));
            const shown = filtered.slice(0, 50);
            listEl.innerHTML = shown.length === 0
                ? `<div style="padding:16px;text-align:center;color:#94a3b8;font-size:13px;">Tidak ada data.</div>`
                : `<div style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">${shown.map(p => leafItemRow(p, 0)).join('')}</div>`;
            wirePilihButtons(listEl);
            return;
        }

        // Tanpa kata kunci -> dikelompokkan per Seksi (bisa expand/collapse),
        // lalu di dalamnya hierarki bertingkat -- SAMA seperti tampilan POK
        // web SiMAB. Tombol Pilih CUMA muncul di baris leaf (kode terpanjang).
        const groups = new Map();
        allPok.forEach(p => {
            const seksi = p.seksi || 'Lainnya';
            if (!groups.has(seksi)) groups.set(seksi, []);
            groups.get(seksi).push(p);
        });

        let html = '';
        groups.forEach((items, seksi) => {
            const isSeksiOpen = expandedSeksi.has(seksi);
            html += `
                <div class="simab-seksiHeader" data-seksi="${escHtml(seksi)}" style="padding:9px 12px;margin-bottom:6px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:700;${simabSeksiColor(seksi)}">
                    ${isSeksiOpen ? '▾' : '▸'} ${escHtml(seksi)} <span style="font-weight:400;opacity:0.7;font-size:11px;">(${items.length} item)</span>
                </div>`;
            if (isSeksiOpen) {
                html += `<div style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin-bottom:10px;">${renderPokTree(seksi, items)}</div>`;
            }
        });
        listEl.innerHTML = html;

        listEl.querySelectorAll('.simab-seksiHeader').forEach(el => {
            el.onclick = () => {
                const seksi = el.dataset.seksi;
                if (expandedSeksi.has(seksi)) expandedSeksi.delete(seksi);
                else expandedSeksi.add(seksi);
                renderMakView();
            };
        });
        listEl.querySelectorAll('.simab-parentRow').forEach(el => {
            el.onclick = () => {
                const key = el.dataset.seksi + '::' + el.dataset.kode;
                if (expandedCodes.has(key)) expandedCodes.delete(key);
                else expandedCodes.add(key);
                renderMakView();
            };
        });
        wirePilihButtons(listEl);
    }

    // Bangun hierarki 1 Seksi: kode 12 char = level Kegiatan (selalu tampil),
    // kode >27 char = leaf (dapat tombol Pilih), sisanya cuma tampil kalau
    // parent-nya sedang di-expand. SAMA PERSIS pola pok.js (web).
    function renderPokTree(seksi, items) {
        let html = '';
        items.forEach(item => {
            const c = String(item.kode);
            const isKegiatanLevel = c.length === 12; // selalu tampil
            const isLeaf = c.length > 27;

            const isChildVisible = Array.from(expandedCodes).some(k => {
                if (!k.startsWith(seksi + '::')) return false;
                const p = k.slice((seksi + '::').length);
                return c.startsWith(p) && c !== p;
            });
            if (!isKegiatanLevel && !isChildVisible) return;

            const depth = c.split('.').length;
            const indentPx = Math.min(depth - 1, 5) * 14;

            if (isLeaf) {
                html += leafItemRow(item, indentPx);
            } else {
                const hasChildren = items.some(ch => String(ch.kode).startsWith(c) && String(ch.kode) !== c);
                const isOpen = expandedCodes.has(seksi + '::' + c);
                html += parentItemRow(item, seksi, depth, indentPx, isOpen, hasChildren);
            }
        });
        return html;
    }

    modal.querySelector('#simab-makSearch').addEventListener('input', renderMakView);
    loadPok();
}
