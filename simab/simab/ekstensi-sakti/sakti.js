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

    // ---- Alat bantu pengembangan: salin struktur form SAKTI (tanpa isi yang diketik) ----
    function terlihat(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
    function bersih(t, n) { return String(t || '').replace(/\s+/g, ' ').trim().slice(0, n || 60); }
    function labelDari(el) {
        if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) return bersih(l.textContent); }
        if (el.getAttribute('aria-label')) return bersih(el.getAttribute('aria-label'));
        const sel = el.closest('td,th,.ui-grid-col-4,.ui-grid-col-3,.form-group,.field,div');
        let kiri = el.closest('td');
        if (kiri && kiri.previousElementSibling) return bersih(kiri.previousElementSibling.textContent);
        return sel ? bersih(sel.textContent, 50) : '';
    }
    function pindai() {
        const hasil = { url: location.pathname, judul: document.title, waktu: new Date().toISOString(), isian: [], tombol: [], tajuk: [] };
        document.querySelectorAll('input, select, textarea').forEach(el => {
            if (!terlihat(el) || el.type === 'hidden' || el.type === 'password') return;
            const d = { tag: el.tagName.toLowerCase(), tipe: el.type || '', id: el.id || '', name: el.name || '', label: labelDari(el),
                placeholder: el.placeholder || '', readonly: !!el.readOnly, disabled: !!el.disabled, kelas: bersih(el.className, 80) };
            if (el.tagName === 'SELECT') d.opsi = [...el.options].slice(0, 40).map(o => bersih(o.text, 50));
            hasil.isian.push(d);
        });
        document.querySelectorAll('button, a.ui-button, input[type=button], input[type=submit], [role=button]').forEach(el => {
            if (!terlihat(el)) return;
            const t = bersih(el.textContent || el.value, 40);
            if (t) hasil.tombol.push({ teks: t, id: el.id || '', kelas: bersih(el.className, 60) });
        });
        document.querySelectorAll('h1,h2,h3,legend,.ui-panel-title,.ui-fieldset-legend').forEach(el => { if (terlihat(el)) hasil.tajuk.push(bersih(el.textContent, 60)); });
        return hasil;
    }
    function tampilkan() {
        const json = JSON.stringify(pindai(), null, 1);
        const w = document.createElement('div');
        w.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px';
        w.innerHTML = '<div style="background:#fff;border-radius:12px;padding:16px;width:min(760px,95vw);font:13px sans-serif"><b>Struktur form SAKTI</b> (tanpa isian yang Anda ketik). Salin lalu tempel ke SiMAB/Claude.<textarea style="width:100%;height:320px;margin-top:8px;font:11px monospace"></textarea><div style="text-align:right;margin-top:8px"><button id="sk-salin" style="padding:6px 14px;background:#0071e3;color:#fff;border:0;border-radius:8px;margin-right:6px">Salin</button><button id="sk-tutup" style="padding:6px 14px;border:1px solid #ccc;border-radius:8px;background:#fff">Tutup</button></div></div>';
        document.body.appendChild(w);
        const ta = w.querySelector('textarea'); ta.value = json; ta.select();
        w.querySelector('#sk-salin').onclick = () => { ta.select(); try { document.execCommand('copy'); } catch (e) { } };
        w.querySelector('#sk-tutup').onclick = () => w.remove();
    }
    const tb = document.createElement('button');
    tb.textContent = 'SiMAB: salin struktur form';
    tb.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483000;padding:5px 10px;font:11px sans-serif;background:#0071e3;color:#fff;border:0;border-radius:8px;opacity:.85;cursor:pointer';
    tb.onclick = tampilkan;
    if (document.body) document.body.appendChild(tb);
})();
