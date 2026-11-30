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
})();
