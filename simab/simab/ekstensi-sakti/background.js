// Menyimpan laporan terakhir tiap tab SAKTI dan menjawab pertanyaan SiMAB.
const BATAS_MS = 150000;   // tab latar bisa dilambatkan Chrome; beri toleransi 2,5 menit
const KUNCI = 'saktiTab';

async function baca() { const o = await chrome.storage.session.get(KUNCI); return o[KUNCI] || {}; }
async function tulis(v) { await chrome.storage.session.set({ [KUNCI]: v }); }

chrome.runtime.onMessage.addListener((msg, sender, balas) => {
    (async () => {
        if (msg && msg.type === 'sakti-ping' && sender.tab) {
            const d = await baca();
            d[sender.tab.id] = { aktif: !!msg.aktif, ts: Date.now() };
            await tulis(d);
            try { await chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.aktif ? 'ON' : '?' }); await chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: msg.aktif ? '#16a34a' : '#9ca3af' }); } catch (e) { }
            balas({ ok: true });
        } else if (msg && msg.type === 'sakti-status') {
            const d = await baca(), now = Date.now();
            const aktif = Object.values(d).some(x => x.aktif && now - x.ts < BATAS_MS);
            balas({ aktif, versi: chrome.runtime.getManifest().version });
        } else if (msg && (msg.type === 'kirim-sakti' || msg.type === 'lanjut-sakti' || msg.type === 'fokus-sakti')) {
            const d = await baca(), now = Date.now();
            const id = Object.entries(d).filter(([, x]) => x.aktif && now - x.ts < BATAS_MS).map(([k]) => Number(k))[0];
            if (id == null) { balas({ ok: false, pesan: 'Tidak ada tab SAKTI yang aktif. Buka dan login SAKTI dulu.' }); return; }
            if (msg.type === 'fokus-sakti') {
                try { await chrome.tabs.update(id, { active: true }); const t = await chrome.tabs.get(id); await chrome.windows.update(t.windowId, { focused: true }); balas({ ok: true }); } catch (e) { balas({ ok: false, pesan: 'Gagal membuka tab SAKTI.' }); }
                return;
            }
            try { await chrome.tabs.sendMessage(id, { type: msg.type === 'kirim-sakti' ? 'jalankan-penuh' : 'lanjut-penuh', job: msg.job, reqId: msg.reqId }); balas({ ok: true }); }
            catch (e) { balas({ ok: false, pesan: 'Tab SAKTI belum memuat ekstensi terbaru. Muat ulang (F5) tab SAKTI lalu coba lagi.' }); }
        } else if (msg && msg.type === 'tte-dnp') {
            balas({ ok: true });      // jawab segera (membuka tab Satu Kemenkeu bisa lama); kegagalan dilaporkan lewat tte-hasil
            mulaiTte(msg, sender).then(async (r) => {
                if (r && r.ok) return;
                try { const tabs = await chrome.tabs.query({ url: 'https://*.github.io/*' }); tabs.forEach(t => chrome.tabs.sendMessage(t.id, { type: 'tte-hasil', reqId: msg.reqId, status: 'galat', pesan: (r && r.pesan) || 'Gagal memulai TTE.', log: '' }).catch(() => { })); } catch (e) { }
            });
        } else if (msg && msg.type === 'tte-hasil' && sender.tab) {
            try { const tabs = await chrome.tabs.query({ url: 'https://*.github.io/*' }); tabs.forEach(t => chrome.tabs.sendMessage(t.id, msg).catch(() => { })); } catch (e) { }
            if (msg.status === 'sukses' || msg.status === 'galat') { await kembaliKeSimab(msg.reqId); }
            balas({ ok: true });
        } else if (msg && msg.type === 'jarwo-baca') {
            try {
                const r = await fetch('https://iqedxrjcosorjwsawowk.supabase.co/functions/v1/jarwo-baca', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ berkas: msg.berkas, mime: msg.mime }) });
                const j = await r.json().catch(() => ({}));
                balas(r.ok ? { hasil: j.hasil, sisa: j.sisa } : { error: j.error || ('Jarwo menjawab ' + r.status) });
            } catch (e) { balas({ error: 'Tidak bisa menghubungi Jarwo: ' + (e.message || e) }); }
        } else if (msg && msg.type === 'drive-info') {
            const s = await chrome.storage.local.get(['driveClientId', 'driveToken', 'driveExp']);
            balas({ redirect: chrome.identity.getRedirectURL(), clientId: s.driveClientId || '', terhubung: !!(s.driveToken && s.driveExp > Date.now()) });
        } else if (msg && msg.type === 'drive-login') {
            try { await driveMasuk(msg.clientId, true); balas({ ok: true }); } catch (e) { balas({ error: String((e && e.message) || e) }); }
        } else if (msg && msg.type === 'drive-upload') {
            try { balas(await driveUnggah(msg)); } catch (e) { balas({ error: String((e && e.message) || e) }); }
        } else if (msg && msg.type === 'reload-ekstensi' && sender.tab) {
            balas({ ok: true }); setTimeout(() => chrome.runtime.reload(), 400);     // dipicu tombol Perbarui di halaman Add-on SiMAB
        } else if (msg && msg.type === 'sakti-hasil' && sender.tab) {
            try { const tabs = await chrome.tabs.query({ url: 'https://*.github.io/*' }); tabs.forEach(t => chrome.tabs.sendMessage(t.id, msg).catch(() => { })); } catch (e) { }
            balas({ ok: true });
        } else balas({});
    })();
    return true;   // jawaban async
});

chrome.tabs.onRemoved.addListener(async (id) => { const d = await baca(); if (d[id]) { delete d[id]; await tulis(d); } });

// Klik ikon ekstensi di bilah atas -> buka kotak salin struktur form di tab SAKTI
chrome.action.onClicked.addListener((tab) => { if (tab && tab.id != null) chrome.tabs.sendMessage(tab.id, { type: 'buka-pemindai' }).catch(() => { }); });

// ===== TTE Eksternal (Satu Kemenkeu > Nadine): SiMAB -> tab Satu Kemenkeu (tte.js) =====
const TTE_URL = 'https://satu.kemenkeu.go.id/nadine/tte-eksternal';
const tungguMs = (ms) => new Promise(r => setTimeout(r, ms));
async function tungguMuat(id, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 25000)) { try { const t = await chrome.tabs.get(id); if (t.status === 'complete') return true; } catch (e) { return false; } await tungguMs(300); }
    return false;
}
async function kembaliKeSimab(reqId) {
    try {
        const o = await chrome.storage.session.get('tteAsal'); const a = (o.tteAsal || {})[reqId]; if (!a) return;
        await chrome.tabs.update(a, { active: true }); const t = await chrome.tabs.get(a); await chrome.windows.update(t.windowId, { focused: true });
        const d = o.tteAsal; delete d[reqId]; await chrome.storage.session.set({ tteAsal: d });
    } catch (e) { }
}
async function mulaiTte(msg, sender) {
    try {
        const tabs = await chrome.tabs.query({ url: 'https://satu.kemenkeu.go.id/*' });
        let tab = tabs.find(t => /\/nadine\//.test(t.url || '')) || tabs[0];
        if (!tab) { tab = await chrome.tabs.create({ url: TTE_URL, active: true }); await tungguMuat(tab.id); }
        else {
            if (!/\/nadine\//.test(tab.url || '')) { await chrome.tabs.update(tab.id, { url: TTE_URL, active: true }); await tungguMuat(tab.id); }
            else await chrome.tabs.update(tab.id, { active: true });
            try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) { }
        }
        let siap = false;
        for (let i = 0; i < 30 && !siap; i++) { try { const r = await chrome.tabs.sendMessage(tab.id, { type: 'tte-ping' }); siap = !!(r && r.ok); } catch (e) { await tungguMs(500); } }
        if (!siap) return { ok: false, pesan: 'Tab Satu Kemenkeu belum memuat ekstensi terbaru. Muat ulang (F5) tab itu atau perbarui ekstensi SAKTI, lalu coba lagi.' };
        if (sender.tab) { const o = await chrome.storage.session.get('tteAsal'); const d = o.tteAsal || {}; d[msg.reqId] = sender.tab.id; await chrome.storage.session.set({ tteAsal: d }); }
        await chrome.tabs.sendMessage(tab.id, { type: 'tte-jalankan', job: msg.job, reqId: msg.reqId });
        return { ok: true };
    } catch (e) { return { ok: false, pesan: 'Gagal memulai TTE: ' + (e.message || e) }; }
}


// ===== Google Drive pengguna (opsional): login OAuth implisit, hanya akses berkas buatan ekstensi (scope drive.file) =====
async function driveMasuk(clientId, interaktif) {
    const s = await chrome.storage.local.get(['driveClientId']);
    const id = (clientId || s.driveClientId || '').trim();
    if (!id) throw new Error('Client ID Google belum diisi.');
    const u = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: id, response_type: 'token', redirect_uri: chrome.identity.getRedirectURL(), scope: 'https://www.googleapis.com/auth/drive.file', prompt: interaktif ? 'consent' : 'none' });
    let url; try { url = await chrome.identity.launchWebAuthFlow({ url: u, interactive: !!interaktif }); } catch (e) { throw new Error(interaktif ? 'Login Google dibatalkan atau ditolak: ' + (e.message || e) : 'Sesi Google habis. Hubungkan ulang Google Drive.'); }
    const p = new URLSearchParams(String(url || '').split('#')[1] || '');
    if (!p.get('access_token')) throw new Error('Google tidak memberi token (' + (p.get('error') || 'tanpa keterangan') + ').');
    await chrome.storage.local.set({ driveClientId: id, driveToken: p.get('access_token'), driveExp: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 - 60000 });
    return p.get('access_token');
}
async function driveToken() {
    const s = await chrome.storage.local.get(['driveToken', 'driveExp']);
    if (s.driveToken && s.driveExp > Date.now()) return s.driveToken;
    return await driveMasuk('', false);
}
async function driveApi(token, path, init) {
    const r = await fetch('https://www.googleapis.com' + path, Object.assign({}, init, { headers: Object.assign({ Authorization: 'Bearer ' + token }, (init && init.headers) || {}) }));
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { }
    if (!r.ok) throw new Error('Google Drive menjawab ' + r.status + ': ' + ((j.error && j.error.message) || t.slice(0, 120)));
    return j;
}
async function driveFolder(token, nama, induk) {
    const q = "name='" + nama.replace(/'/g, "\\'") + "' and mimeType='application/vnd.google-apps.folder' and trashed=false and '" + (induk || 'root') + "' in parents";
    const c = await driveApi(token, '/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(q));
    if (c.files && c.files[0]) return c.files[0].id;
    const n = await driveApi(token, '/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nama, mimeType: 'application/vnd.google-apps.folder', parents: [induk || 'root'] }) });
    return n.id;
}
async function driveUnggah(m) {
    const token = await driveToken();
    let induk = null; for (const f of (m.folder || [])) induk = await driveFolder(token, f, induk);
    const batas = 'simab' + Date.now(), meta = JSON.stringify({ name: m.nama, parents: induk ? [induk] : undefined, mimeType: 'application/pdf' });
    const bin = Uint8Array.from(atob(m.berkas), c => c.charCodeAt(0));
    const enc = new TextEncoder(), a = enc.encode('--' + batas + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + batas + '\r\nContent-Type: application/pdf\r\n\r\n'), z = enc.encode('\r\n--' + batas + '--');
    const badan = new Uint8Array(a.length + bin.length + z.length); badan.set(a, 0); badan.set(bin, a.length); badan.set(z, a.length + bin.length);
    const j = await driveApi(token, '/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + batas }, body: badan });
    return { id: j.id, link: j.webViewLink || ('https://drive.google.com/file/d/' + j.id + '/view') };
}
