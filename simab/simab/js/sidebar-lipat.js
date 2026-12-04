/** Grup menu sidebar bisa dilipat (klik judul grup). Status lipat disimpan per browser;
 *  grup yang memuat menu aktif otomatis terbuka. */
(function () {
    const KEY = 'sidebarLipat';
    const baca = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
    const simpan = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { } };
    function pasang() {
        const nav = document.querySelector('aside nav'); if (!nav || nav.dataset.lipat) return;
        nav.dataset.lipat = '1';
        const st = document.createElement('style');
        st.textContent = `.sb-head{cursor:pointer;user-select:none;display:flex;align-items:center;justify-content:space-between}
        .sb-head:hover{opacity:1!important}.sb-head i{font-size:9px;transition:transform .15s}
        .sb-grup.lipat>.sb-head i{transform:rotate(-90deg)}.sb-grup.lipat>.sb-isi{display:none}`;
        document.head.appendChild(st);
        const status = baca();
        [...nav.children].filter(e => e.matches('div.uppercase')).forEach(h => {
            const isi = h.nextElementSibling; if (!isi || !isi.classList.contains('space-y-0.5')) return;
            const nama = h.textContent.trim();
            const g = document.createElement('div'); g.className = 'sb-grup';
            h.parentNode.insertBefore(g, h);
            h.classList.add('sb-head'); isi.classList.add('sb-isi');
            h.innerHTML = '<span>' + nama.replace(/&/g, '&amp;') + '</span><i class="fa-solid fa-chevron-down"></i>';
            g.append(h, isi);
            if (status[nama]) g.classList.add('lipat');
            h.onclick = () => { g.classList.toggle('lipat'); const s = baca(); s[nama] = g.classList.contains('lipat') ? 1 : 0; simpan(s); };
        });
        // buka grup yang memuat menu aktif
        const buka = () => nav.querySelectorAll('.sb-grup.lipat').forEach(g => { if (g.querySelector('.is-active')) g.classList.remove('lipat'); });
        new MutationObserver(buka).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
        buka();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasang); else pasang();
})();
