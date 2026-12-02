// Jalan di halaman SiMAB (dashboard): meneruskan status sesi SAKTI ke halaman lewat window.postMessage.
(function () {
    if (!document.getElementById('sakti-status')) return;     // bukan dashboard SiMAB
    function kirim() {
        try {
            chrome.runtime.sendMessage({ type: 'sakti-status' }, (r) => {
                if (chrome.runtime.lastError || !r) return;
                window.postMessage({ simab: 'sakti-status', aktif: !!r.aktif, versi: r.versi, ts: Date.now() }, location.origin);
            });
        } catch (e) { /* ekstensi dimuat ulang */ }
    }
    kirim();
    setInterval(kirim, 10000);
    // Perintah dari halaman SiMAB -> ekstensi -> tab SAKTI
    window.addEventListener('message', (e) => {
        const m = e.data;
        if (e.source === window && m && m.simabCmd === 'ping-sakti') {      // klik penanda status di SiMAB: perbarui seketika
            kirim(); window.postMessage({ simab: 'sakti-ack', cmd: 'ping-sakti', reqId: m.reqId, ok: true }, location.origin); return;
        }
        if (e.source !== window || !m || !/^((kirim|lanjut|fokus)-sakti|reload-ekstensi|tte-dnp)$/.test(m.simabCmd || '')) return;
        try {
            chrome.runtime.sendMessage({ type: m.simabCmd, job: m.job, reqId: m.reqId }, (r) => {
                const gagal = chrome.runtime.lastError;
                window.postMessage({ simab: 'sakti-ack', cmd: m.simabCmd, reqId: m.reqId, ok: !!(r && r.ok), pesan: (r && r.pesan) || (gagal && gagal.message) || '' }, location.origin);
            });
        } catch (err) { window.postMessage({ simab: 'sakti-ack', cmd: m.simabCmd, reqId: m.reqId, ok: false, pesan: 'Ekstensi dimuat ulang. Muat ulang halaman SiMAB (F5).' }, location.origin); }
    });
    try { chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.type === 'sakti-hasil') window.postMessage(Object.assign({}, msg, { simab: 'sakti-hasil' }), location.origin);
        else if (msg && msg.type === 'tte-hasil') window.postMessage(Object.assign({}, msg, { simab: 'tte-hasil' }), location.origin); }); } catch (e) { }
})();
