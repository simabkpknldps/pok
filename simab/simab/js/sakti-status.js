/**
 * Penanda sesi SAKTI di navbar (di samping nama).
 * Status datang dari ekstensi (ekstensi-sakti/) lewat window.postMessage {simab:'sakti-status', aktif}.
 * Tanpa ekstensi atau tanpa tab SAKTI: "Tidak aktif" -> data hanya disimpan di SiMAB.
 */
(function () {
    const BASI_MS = 45000;
    let aktif = false, terakhir = 0, adaEkstensi = false;

    function gambar() {
        const el = document.getElementById('sakti-status');
        if (!el) return;
        const hidup = aktif && (Date.now() - terakhir) < BASI_MS;
        el.style.color = hidup ? '#166534' : '#6b7280';
        el.style.background = hidup ? '#dcfce7' : '#f1f5f9';
        el.querySelector('.sk-dot').style.background = hidup ? '#22c55e' : '#9ca3af';
        el.querySelector('.sk-txt').textContent = hidup ? 'SAKTI aktif' : (adaEkstensi ? 'SAKTI tidak aktif' : 'SAKTI: ekstensi belum terdeteksi');
        el.title = hidup ? 'Sesi SAKTI terdeteksi. Data yang disimpan di SiMAB dapat ikut dicatat di SAKTI.'
            : (adaEkstensi ? 'Tidak ada sesi SAKTI yang login. Data hanya tersimpan di SiMAB. Buka dan login SAKTI di tab lain.'
                : 'Ekstensi SiMAB-SAKTI belum terdeteksi. Data hanya tersimpan di SiMAB.');
        document.dispatchEvent(new CustomEvent('sakti-status', { detail: { aktif: hidup } }));
    }

    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data || e.data.simab !== 'sakti-status') return;
        adaEkstensi = true; aktif = !!e.data.aktif; terakhir = Date.now(); if (e.data.versi) window.saktiVersi = e.data.versi; gambar();
    });
    window.saktiAktif = () => aktif && (Date.now() - terakhir) < BASI_MS;

    const mulai = () => { gambar(); setInterval(gambar, 5000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();
