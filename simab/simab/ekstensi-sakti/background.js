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
