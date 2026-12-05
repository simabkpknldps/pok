/** Tampilan HP: bilah bawah, menu "Lainnya", dan tabel -> kartu.
 *  Aktif hanya bila lebar layar <= 820px (lihat css/mobile.css); di laptop tidak melakukan apa-apa. */
(function () {
    const mq = window.matchMedia('(max-width: 820px)');
    const HALAMAN_KARTU = ['kegiatan', 'perjadin', 'perbantuan', 'log', 'monitoring', 'pengingat', 'info', 'addon', 'referensi'];
    const NAV = [
        ['dashboard', 'fa-house', 'Beranda'], ['kegiatan', 'fa-list-check', 'Kegiatan'],
        ['perjadin', 'fa-wallet', 'Perjadinku'], ['kalender', 'fa-regular fa-calendar', 'Kalender'], ['_menu', 'fa-table-cells-large', 'Lainnya']
    ];
    function halamanAktif() {
        const b = document.querySelector('aside .sidebar-nav-btn.is-active');
        const m = b && (b.getAttribute('onclick') || '').match(/navigate\('([^']+)'\)/);
        return m ? m[1] : '';
    }
    function pasangNav() {
        if (document.getElementById('mb-nav')) return;
        const n = document.createElement('nav'); n.id = 'mb-nav'; n.setAttribute('aria-label', 'Menu utama');
        n.innerHTML = NAV.map(([k, ik, t]) => `<button type="button" data-k="${k}"><i class="${ik.includes(' ') ? ik : 'fa-solid ' + ik}"></i>${t}</button>`).join('');
        n.addEventListener('click', e => {
            const b = e.target.closest('button'); if (!b) return;
            if (b.dataset.k === '_menu') { document.body.classList.toggle('mb-menu'); }
            else { document.body.classList.remove('mb-menu'); if (typeof navigate === 'function') navigate(b.dataset.k); }
            tandai();
        });
        document.body.appendChild(n);
    }
    function tandai() {
        const n = document.getElementById('mb-nav'); if (!n) return;
        const buka = document.body.classList.contains('mb-menu'), h = halamanAktif();
        n.querySelectorAll('button').forEach(b => {
            const k = b.dataset.k;
            b.classList.toggle('on', buka ? k === '_menu' : (k === h || (k === '_menu' && !NAV.some(x => x[0] === h) && !!h)));
        });
    }
    function kartuTabel() {
        if (!mq.matches) return;
        const app = document.getElementById('app'); if (!app) return;
        const kartu = HALAMAN_KARTU.includes(halamanAktif());
        app.querySelectorAll('table').forEach(t => {
            const ths = [...t.querySelectorAll('thead th')];
            const ok = kartu && ths.length && ths.length <= 12 && !t.querySelector('thead [colspan], thead [rowspan]');
            if (!ok) {
                if (!t.closest('.overflow-x-auto, .overflow-auto, .mb-scroll') && t.parentElement) t.parentElement.classList.add('mb-scroll');
                return;
            }
            t.classList.add('mb-cards');
            const label = ths.map(h => h.textContent.trim().replace(/\s+/g, ' '));
            t.querySelectorAll('tbody tr').forEach(tr => {
                let i = 0;
                [...tr.children].forEach(td => {
                    if (td.hasAttribute('data-label')) { i += td.colSpan || 1; return; }
                    td.setAttribute('data-label', (td.colSpan || 1) > 1 ? '' : (label[i] || ''));
                    i += td.colSpan || 1;
                });
            });
        });
    }
    let jadwal = 0;
    function tunda() { cancelAnimationFrame(jadwal); jadwal = requestAnimationFrame(() => { kartuTabel(); tandai(); }); }
    function mulai() {
        pasangNav();
        const app = document.getElementById('app');
        if (app) new MutationObserver(tunda).observe(app, { childList: true, subtree: true });
        const aside = document.querySelector('aside');
        if (aside) {
            new MutationObserver(tunda).observe(aside, { subtree: true, attributes: true, attributeFilter: ['class'] });
            aside.addEventListener('click', e => { if (e.target.closest('.sidebar-nav-btn')) setTimeout(() => { document.body.classList.remove('mb-menu'); tandai(); }, 0); });
        }
        mq.addEventListener && mq.addEventListener('change', () => { document.body.classList.remove('mb-menu'); tunda(); });
        tunda();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
})();
