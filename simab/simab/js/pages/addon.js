/**
 * Halaman Add-on: ekstensi browser pendukung SiMAB.
 *  - Superadmin mengunggah ZIP (versi dibaca otomatis dari manifest.json) -> bucket 'addon' + tabel 'addon'.
 *  - Semua pegawai: "Pasang" = SiMAB menulis berkas ekstensi ke folder pilihan (File System Access API),
 *    lalu pengguna memuatnya sekali lewat "Load unpacked". "Perbarui" = menimpa berkas di folder yang sama
 *    (ekstensi SAKTI juga dimuat ulang otomatis). Update baru muncul di lonceng notifikasi.
 *  Browser tidak mengizinkan situs memasang ekstensi di luar toko resmi, jadi langkah "Load unpacked" tetap manual (sekali saja).
 */
const AD_PRESET = {
    sakti: { ikon: 'fa-link' },
    perjadin: { ikon: 'fa-clipboard-check' }
};
let adList = [];
let adJSZipP = null;

const adEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const adNip = () => localStorage.getItem('nip') || '';
const adSuper = () => localStorage.getItem('superadmin') === '1';
const adKunciVer = slug => 'addonVer_' + adNip() + '_' + slug;
const adBrowser = () => /Edg\//.test(navigator.userAgent) ? { nama: 'Edge', url: 'edge://extensions' } : { nama: 'Chrome', url: 'chrome://extensions' };

function adBanding(a, b) {
    const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0), pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
}
function adTerpasang(slug) {
    if (slug === 'sakti' && window.saktiVersi) return { versi: window.saktiVersi, otomatis: true };
    let v = null; try { v = localStorage.getItem(adKunciVer(slug)); } catch (e) { }
    return v ? { versi: v, otomatis: false } : null;
}
function adJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return adJSZipP || (adJSZipP = new Promise((ok, gagal) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
        s.onload = () => ok(window.JSZip); s.onerror = () => { adJSZipP = null; gagal(new Error('Gagal memuat pustaka ZIP (periksa koneksi).')); };
        document.head.appendChild(s);
    }));
}
// Membaca ZIP; folder induk tunggal (mis. "simab-checker-extension/") dibuang otomatis.
async function adBacaZip(buf) {
    const JSZip = await adJSZip(), zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter(n => !zip.files[n].dir && !/(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(n));
    const mf = names.filter(n => /(^|\/)manifest\.json$/.test(n)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
    if (!mf) throw new Error('manifest.json tidak ditemukan di dalam ZIP.');
    const akar = mf.slice(0, mf.length - 'manifest.json'.length);
    const manifest = JSON.parse(await zip.files[mf].async('string'));
    const files = names.filter(n => n.startsWith(akar)).map(n => ({ path: n.slice(akar.length), entry: zip.files[n] }));
    return { manifest, files };
}
async function adTulis(dir, files) {
    for (const f of files) {
        const parts = f.path.split('/').filter(Boolean);
        if (!parts.length || parts.some(p => p === '..' || p === '.')) throw new Error('Nama berkas tidak aman di ZIP: ' + f.path);
        const nama = parts.pop(); let d = dir;
        for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
        const fh = await d.getFileHandle(nama, { create: true }), w = await fh.createWritable();
        await w.write(await f.entry.async('uint8array')); await w.close();
    }
}
// Menyimpan folder pilihan (agar pembaruan berikutnya cukup satu klik)
function adDb() { return new Promise((ok, gagal) => { const r = indexedDB.open('simab-addon', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => gagal(r.error); }); }
async function adSimpanHandle(slug, h) { try { const db = await adDb(); await new Promise((ok, g) => { const t = db.transaction('h', 'readwrite'); t.objectStore('h').put(h, adNip() + '_' + slug); t.oncomplete = ok; t.onerror = () => g(t.error); }); } catch (e) { } }
async function adAmbilHandle(slug) { try { const db = await adDb(); return await new Promise((ok, g) => { const q = db.transaction('h').objectStore('h').get(adNip() + '_' + slug); q.onsuccess = () => ok(q.result || null); q.onerror = () => g(q.error); }); } catch (e) { return null; } }
async function adUnduhBuf(a) {
    const { data, error } = await sb.storage.from('addon').download(a.berkas);
    if (error) throw new Error(error.message || 'Gagal mengunduh ZIP.');
    return await data.arrayBuffer();
}

function adModal(html) {
    document.getElementById('ad-modal')?.remove();
    const w = document.createElement('div'); w.id = 'ad-modal';
    w.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:16px';
    w.innerHTML = `<div style="background:#fff;border-radius:20px;max-width:520px;width:100%;max-height:90vh;overflow:auto;padding:24px;box-shadow:0 20px 60px -10px rgba(0,0,0,.35)">${html}</div>`;
    w.addEventListener('click', e => { if (e.target === w) w.remove(); });
    document.body.appendChild(w); return w;
}
const adTutupModal = () => document.getElementById('ad-modal')?.remove();

function adGambar() {
    const box = document.getElementById('ad-daftar'); if (!box) return;
    if (!adList.length) { box.innerHTML = `<div class="ad-card text-slate-500 text-sm">Belum ada add-on.${adSuper() ? ' Klik <b>Unggah add-on</b> untuk menambahkan.' : ' Hubungi superadmin.'}</div>`; return; }
    box.innerHTML = adList.map(a => {
        const t = adTerpasang(a.slug), baru = t && adBanding(a.versi, t.versi) > 0;
        const pill = !t ? '<span class="ad-pill na">Belum terpasang</span>'
            : baru ? `<span class="ad-pill upd"><i class="fa-solid fa-arrow-up"></i> Update tersedia (terpasang v${adEsc(t.versi)})</span>`
                : `<span class="ad-pill ok"><i class="fa-solid fa-circle-check"></i> Terpasang v${adEsc(t.versi)}</span>`;
        const ket = t && !t.otomatis ? '<div class="text-[11px]" style="color:#6e6e73">Versi tercatat dari pemasangan lewat halaman ini.</div>' : '';
        const tgl = a.diunggah_pada ? new Date(a.diunggah_pada).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
        return `<div class="ad-card"><div class="flex gap-4 items-start">
            <div class="ad-ico"><i class="fa-solid ${(AD_PRESET[a.slug] || {}).ikon || 'fa-puzzle-piece'}"></i></div>
            <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2"><div class="font-bold text-base">${adEsc(a.nama)}</div>${pill}</div>
                <div class="text-sm mt-1" style="color:#3a3a3c">${adEsc(a.deskripsi || '')}</div>
                <div class="text-xs mt-1" style="color:#6e6e73">Versi terbaru v${adEsc(a.versi)}${tgl ? ' · ' + tgl : ''}${a.ukuran ? ' · ' + Math.max(1, Math.round(a.ukuran / 1024)) + ' KB' : ''}</div>
                ${a.catatan ? `<div class="text-xs mt-1" style="color:#6e6e73">Catatan rilis: ${adEsc(a.catatan)}</div>` : ''}
                ${ket}
                <div class="flex flex-wrap gap-2 mt-3">
                    ${baru ? `<button class="ad-btn hijau" onclick="adPerbarui('${a.slug}')"><i class="fa-solid fa-arrow-up"></i> Perbarui ke v${adEsc(a.versi)}</button>` : ''}
                    <button class="ad-btn ${t ? '' : 'utama'}" onclick="adPasang('${a.slug}')"><i class="fa-solid fa-download"></i> ${t ? 'Pasang ulang' : 'Pasang ke browser'}</button>
                    <button class="ad-btn" onclick="adUnduh('${a.slug}')"><i class="fa-solid fa-file-zipper"></i> Unduh ZIP</button>
                    ${adSuper() ? `<button class="ad-btn" onclick="adBukaUnggah('${a.slug}')"><i class="fa-solid fa-upload"></i> Unggah versi baru</button><button class="ad-btn merah" onclick="adHapus('${a.slug}')"><i class="fa-solid fa-trash"></i></button>` : ''}
                </div>
            </div></div></div>`;
    }).join('');
}

async function adMuat() {
    const info = document.getElementById('ad-info');
    try {
        await waitSupabaseAuthReady();
        const { data, error } = await sb.from('addon').select('*').order('nama');
        if (error) throw error;
        adList = data || []; if (info) info.innerHTML = '';
    } catch (e) {
        adList = [];
        if (info) info.innerHTML = `<div class="p-3 rounded-lg" style="background:#fef2f2;color:#b91c1c">Gagal memuat daftar add-on: ${adEsc(e.message || e)}${/addon|relation|schema/i.test(e.message || '') ? '. Jalankan <b>supabase-addon.sql</b> di Supabase.' : ''}</div>`;
    }
    adGambar();
}

function adPetunjukPasang(a, namaFolder) {
    const b = adBrowser();
    const w = adModal(`<h3 style="font-size:18px;font-weight:700;margin-bottom:6px">Berkas add-on sudah ditulis</h3>
        <p style="font-size:13px;color:#3a3a3c">Berkas <b>${adEsc(a.nama)}</b> v${adEsc(a.versi)} tersimpan di folder <b>${adEsc(namaFolder)}</b>. Tinggal satu langkah manual (hanya sekali):</p>
        <ol style="margin:10px 0 0 18px;font-size:13px;line-height:1.7;color:#1d1d1f;list-style:decimal">
            <li>Buka alamat <b>${b.url}</b> di tab baru ${adEsc(b.nama)} <button class="ad-btn" style="height:28px;padding:0 10px" id="ad-salin">Salin alamat</button></li>
            <li>Aktifkan <b>Developer mode</b> (pojok kanan atas atau kiri bawah).</li>
            <li>Klik <b>Load unpacked</b> (Muat yang belum dikemas), lalu pilih folder <b>${adEsc(namaFolder)}</b>.</li>
            <li>Kembali ke SiMAB, tekan <b>Segarkan</b>. Pastikan ekstensi diizinkan pada situs yang dibutuhkan (Allow / izinkan).</li>
        </ol>
        <p style="font-size:12px;color:#6e6e73;margin-top:10px">Pembaruan berikutnya cukup tekan tombol <b>Perbarui</b> di halaman ini. Jangan memindahkan atau menghapus folder tersebut.</p>
        <div style="text-align:right;margin-top:16px"><button class="ad-btn utama" onclick="adTutupModal()">Mengerti</button></div>`);
    w.querySelector('#ad-salin').onclick = async (e) => { try { await navigator.clipboard.writeText(b.url); e.target.textContent = 'Tersalin'; } catch (_) { e.target.textContent = 'Salin manual'; } };
}

async function adPasang(slug) {
    const a = adList.find(x => x.slug === slug); if (!a) return;
    if (!window.showDirectoryPicker) { alert('Browser ini tidak mendukung pemasangan langsung. Gunakan Microsoft Edge atau Google Chrome versi terbaru di komputer, atau pakai tombol Unduh ZIP.'); return; }
    alert('Pilih (atau buat) FOLDER KOSONG untuk menyimpan add-on ini, misalnya Documents\\SiMAB-Addon\\' + slug + '. Jangan pilih folder Documents/Downloads/Desktop langsung.');
    let dir;
    try { dir = await window.showDirectoryPicker({ id: 'simab-' + slug, mode: 'readwrite' }); }
    catch (e) { if (e.name !== 'AbortError') alert('Folder tidak dapat dipakai: ' + (e.message || e) + '\nCoba buat subfolder baru, mis. Documents\\SiMAB-Addon.'); return; }
    try {
        let ada = false; for await (const _ of dir.values()) { ada = true; break; }
        if (ada && !confirm('Folder tidak kosong. Berkas add-on akan menimpa berkas yang namanya sama. Lanjutkan?')) return;
        const z = await adBacaZip(await adUnduhBuf(a));
        prog('Menulis berkas ke folder add-on…');
        await adTulis(dir, z.files); await adSimpanHandle(slug, dir);
        try { localStorage.setItem(adKunciVer(slug), a.versi); } catch (e) { }
        adGambar(); adPetunjukPasang(a, dir.name);
    } catch (e) { alert('Gagal menulis berkas: ' + (e.message || e)); }
}

async function adPerbarui(slug) {
    const a = adList.find(x => x.slug === slug); if (!a) return;
    if (!window.showDirectoryPicker) { alert('Browser ini tidak mendukung pembaruan langsung. Unduh ZIP lalu timpa folder add-on secara manual.'); return; }
    try {
        let dir = await adAmbilHandle(slug);
        if (dir) { let p = await dir.queryPermission({ mode: 'readwrite' }); if (p !== 'granted') p = await dir.requestPermission({ mode: 'readwrite' }); if (p !== 'granted') dir = null; }
        if (!dir) {
            alert('Pilih folder tempat add-on ini dipasang (folder yang dulu Anda pilih saat memasang).');
            try { dir = await window.showDirectoryPicker({ id: 'simab-' + slug, mode: 'readwrite' }); } catch (e) { return; }
        }
        adModal(`<div style="text-align:center;padding:12px 0"><div style="width:42px;height:42px;margin:0 auto 14px;border:4px solid #e5e5ea;border-top-color:#0071e3;border-radius:50%;animation:adputar .8s linear infinite"></div><style>@keyframes adputar{to{transform:rotate(360deg)}}</style><h3 style="font-size:17px;font-weight:700;margin-bottom:6px">Memperbarui add-on…</h3><p id="ad-prog" style="font-size:13px;color:#6e6e73">Mengunduh berkas v${adEsc(a.versi)}. Jangan tutup halaman ini.</p></div>`);
        const prog = (t) => { const e = document.getElementById('ad-prog'); if (e) e.textContent = t; };
        const z = await adBacaZip(await adUnduhBuf(a));
        try { const mf = await (await (await dir.getFileHandle('manifest.json')).getFile()).text(); if (JSON.parse(mf).name !== z.manifest.name && !confirm('Folder ini berisi add-on lain ("' + JSON.parse(mf).name + '"). Tetap timpa?')) { adTutupModal(); return; } } catch (e) { if (!confirm('Folder ini belum berisi add-on. Tetap tulis berkas ke sini?')) return; }
        await adTulis(dir, z.files); await adSimpanHandle(slug, dir);
        try { localStorage.setItem(adKunciVer(slug), a.versi); } catch (e) { }
        let otomatis = false;
        if (slug === 'sakti' && window.saktiVersi) { window.postMessage({ simabCmd: 'reload-ekstensi', reqId: 'rl' + Date.now() }, location.origin); otomatis = true; }
        adGambar();
        const b = adBrowser();
        const sakti = slug === 'sakti';
        adModal(`<div style="text-align:center"><div style="width:46px;height:46px;margin:0 auto 12px;border-radius:50%;background:#e9f9ee;color:#248a3d;display:flex;align-items:center;justify-content:center;font-size:22px"><i class="fa-solid fa-check"></i></div>
            <h3 style="font-size:18px;font-weight:700;margin-bottom:6px">Add-on diperbarui ke v${adEsc(a.versi)}</h3>
            <p style="font-size:13px;color:#3a3a3c;line-height:1.55;text-align:left">${otomatis ? 'Ekstensi sudah dimuat ulang otomatis.' : `Satu langkah lagi: buka <b>${b.url}</b> lalu klik <b>Reload</b> pada kartu add-on ini.`}
            Tekan <b>OK</b> untuk memuat ulang halaman SiMAB${sakti ? ', lalu muat ulang (F5) juga tab SAKTI yang sedang terbuka' : ''} supaya versi baru dipakai.</p></div>
            <div style="text-align:center;margin-top:16px"><button class="ad-btn utama" onclick="location.reload()">OK, muat ulang halaman</button></div>`);
        adCekUpdate();
    } catch (e) { adTutupModal(); alert('Gagal memperbarui: ' + (e.message || e)); }
}

async function adUnduh(slug) {
    const a = adList.find(x => x.slug === slug); if (!a) return;
    try {
        const blob = new Blob([await adUnduhBuf(a)], { type: 'application/zip' }), u = URL.createObjectURL(blob), l = document.createElement('a');
        l.href = u; l.download = slug + '-' + a.versi + '.zip'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    } catch (e) { alert('Gagal mengunduh: ' + (e.message || e)); }
}

function adBukaUnggah(slugAwal) {
    if (!adSuper()) return;
    const w = adModal(`<h3 style="font-size:18px;font-weight:700">Unggah add-on</h3>
        <label class="ad-lbl">Berkas ZIP ekstensi (harus berisi manifest.json)</label>
        <input type="file" id="ad-f" accept=".zip" class="ad-in" style="padding-top:6px">
        <div id="ad-prev" style="font-size:12px;margin-top:6px;color:#6e6e73"></div>
        <label class="ad-lbl">Jenis add-on</label>
        <select id="ad-slug" class="ad-in"><option value="sakti">Ekstensi SAKTI (deteksi sesi &amp; catat perintah bayar)</option><option value="perjadin">Cek Kegiatan Perjadin Nasional</option><option value="lain">Lainnya…</option></select>
        <input id="ad-slug2" class="ad-in hidden" style="margin-top:6px" placeholder="kode singkat, huruf kecil tanpa spasi (mis. rekening)">
        <label class="ad-lbl">Deskripsi</label><input id="ad-desk" class="ad-in">
        <label class="ad-lbl">Catatan rilis (opsional)</label><input id="ad-cat" class="ad-in" placeholder="Apa yang baru di versi ini">
        <div style="text-align:right;margin-top:16px"><button class="ad-btn" onclick="adTutupModal()">Batal</button> <button class="ad-btn utama" id="ad-go" disabled>Unggah</button></div>`);
    const $ = s => w.querySelector(s); let info = null, file = null;
    if (slugAwal && ['sakti', 'perjadin'].includes(slugAwal)) $('#ad-slug').value = slugAwal; else if (slugAwal) { $('#ad-slug').value = 'lain'; $('#ad-slug2').classList.remove('hidden'); $('#ad-slug2').value = slugAwal; }
    $('#ad-slug').onchange = () => $('#ad-slug2').classList.toggle('hidden', $('#ad-slug').value !== 'lain');
    $('#ad-f').onchange = async (e) => {
        file = e.target.files[0]; info = null; $('#ad-go').disabled = true; if (!file) return;
        $('#ad-prev').textContent = 'Membaca ZIP…';
        try {
            const z = await adBacaZip(await file.arrayBuffer()); info = z.manifest;
            $('#ad-prev').innerHTML = `Terbaca: <b>${adEsc(info.name)}</b> · versi <b>${adEsc(info.version)}</b> · ${z.files.length} berkas`;
            if (!$('#ad-desk').value) $('#ad-desk').value = info.description || '';
            if (!slugAwal) { if (/sakti/i.test(info.name)) $('#ad-slug').value = 'sakti'; else if (/perjadin|cek kegiatan/i.test(info.name)) $('#ad-slug').value = 'perjadin'; else $('#ad-slug').value = 'lain'; $('#ad-slug').onchange(); }
            $('#ad-go').disabled = !info.version;
        } catch (err) { $('#ad-prev').innerHTML = '<span style="color:#b91c1c">' + adEsc(err.message || err) + '</span>'; }
    };
    $('#ad-go').onclick = async () => {
        let slug = $('#ad-slug').value === 'lain' ? $('#ad-slug2').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') : $('#ad-slug').value;
        if (!slug) { alert('Isi kode singkat add-on.'); return; }
        const lama = adList.find(x => x.slug === slug);
        if (lama && adBanding(info.version, lama.versi) <= 0 && !confirm('Versi ' + info.version + ' tidak lebih baru dari versi terunggah (' + lama.versi + '). Tetap unggah?')) return;
        $('#ad-go').disabled = true; $('#ad-go').textContent = 'Mengunggah…';
        try {
            const path = slug + '/' + slug + '-' + info.version + '.zip';
            const up = await sb.storage.from('addon').upload(path, file, { upsert: true, contentType: 'application/zip' });
            if (up.error) throw new Error(up.error.message);
            const { error } = await sb.from('addon').upsert({ slug, nama: info.name, deskripsi: $('#ad-desk').value.trim(), versi: info.version, berkas: path, ukuran: file.size, catatan: $('#ad-cat').value.trim(), diunggah_oleh: localStorage.getItem('nama') || adNip(), diunggah_pada: new Date().toISOString() });
            if (error) throw new Error(error.message);
            if (lama && lama.berkas && lama.berkas !== path) { try { await sb.storage.from('addon').remove([lama.berkas]); } catch (_) { } }
            adTutupModal(); await adMuat(); adCekUpdate();
        } catch (err) { alert('Gagal mengunggah: ' + (err.message || err) + (/bucket|policy|row-level/i.test(err.message || '') ? '\nPastikan supabase-addon.sql sudah dijalankan.' : '')); $('#ad-go').disabled = false; $('#ad-go').textContent = 'Unggah'; }
    };
}

async function adHapus(slug) {
    const a = adList.find(x => x.slug === slug); if (!a || !adSuper()) return;
    if (!confirm('Hapus add-on "' + a.nama + '" dari daftar? Pegawai tidak bisa lagi memasangnya.')) return;
    try {
        try { await sb.storage.from('addon').remove([a.berkas]); } catch (_) { }
        const { error } = await sb.from('addon').delete().eq('slug', slug); if (error) throw error;
        await adMuat(); adCekUpdate();
    } catch (e) { alert('Gagal menghapus: ' + (e.message || e)); }
}

// Notifikasi lonceng bila ada versi lebih baru dari yang terpasang (hanya untuk add-on yang sudah pernah dipasang)
async function adCekUpdate() {
    if (!adNip()) return;
    try {
        await waitSupabaseAuthReady();
        const { data, error } = await sb.from('addon').select('slug,nama,versi,diunggah_pada');
        if (error || !data) return;
        window.__addonNotif = data.filter(a => { const t = adTerpasang(a.slug); return t && adBanding(a.versi, t.versi) > 0; }).map(a => ({
            id: 'addon-' + a.slug + '-' + a.versi, tanggal: String(a.diunggah_pada || '').slice(0, 10), judul: 'Pembaruan add-on: ' + a.nama + ' v' + a.versi,
            isi: 'Klik untuk membuka halaman Add-on, lalu tekan Perbarui.', aksi: 'addon', tanpaAwalan: true
        }));
        if (typeof refreshNotifikasi === 'function') refreshNotifikasi();
    } catch (_) { }
}
(function () {
    const mulai = () => { setTimeout(adCekUpdate, 4000); setInterval(adCekUpdate, 600000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();

function initAddonPage() {
    const b = document.getElementById('ad-tambah'); if (b && adSuper()) b.classList.remove('hidden');
    adMuat();
}
Object.assign(window, { initAddonPage, adMuat, adPasang, adPerbarui, adUnduh, adBukaUnggah, adHapus, adTutupModal, adCekUpdate, adBanding, adBacaZip, adTulis });
