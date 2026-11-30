// Jalan di halaman SAKTI. Hanya melaporkan "sudah login atau belum" (ada menu & jam server atau tidak).
(function () {
    function sudahLogin() {
        const menu = document.querySelector('input[placeholder="Pencarian Menu"]');
        const teks = (document.body && document.body.innerText) || '';
        return !!menu || /Waktu Server/i.test(teks);
    }
    function lapor() {
        try { chrome.runtime.sendMessage({ type: 'sakti-ping', aktif: sudahLogin() }); } catch (e) { /* ekstensi dimuat ulang */ }
    }
    lapor();
    setInterval(lapor, 15000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lapor(); });
})();
