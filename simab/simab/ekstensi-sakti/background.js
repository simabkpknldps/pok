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
        } else balas({});
    })();
    return true;   // jawaban async
});

chrome.tabs.onRemoved.addListener(async (id) => { const d = await baca(); if (d[id]) { delete d[id]; await tulis(d); } });

// Klik ikon ekstensi di bilah atas -> buka kotak salin struktur form di tab SAKTI
chrome.action.onClicked.addListener((tab) => { if (tab && tab.id != null) chrome.tabs.sendMessage(tab.id, { type: 'buka-pemindai' }).catch(() => { }); });
