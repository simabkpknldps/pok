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
    // Label dicari dari POSISI di layar (SAKTI = Angular/PrimeNG, isian tanpa id/name).
    function kumpulTeks(doc) {
        const out = [];
        doc.querySelectorAll('label,span,td,th,div,p,b,strong,legend,a,li').forEach(n => {
            if (!terlihat(n)) return;
            let t = ''; n.childNodes.forEach(c => { if (c.nodeType === 3) t += c.textContent; });
            t = bersih(t, 60); if (t.length < 2) return;
            const r = n.getBoundingClientRect();
            out.push({ t, x1: r.left, x2: r.right, y1: r.top, y2: r.bottom });
        });
        return out;
    }
    function komponenEl(el) { let p = el; while (p && p.tagName) { if (/^P-(DROPDOWN|CALENDAR|RADIOBUTTON|CHECKBOX|INPUTNUMBER|AUTOCOMPLETE)$/i.test(p.tagName)) return p; p = p.parentElement; } return null; }
    function labelGeo(el, teks) {
        const pc = komponenEl(el);
        const radioAtauCek0 = el.type === 'radio' || el.type === 'checkbox';
        if (pc && radioAtauCek0) {                      // label PrimeNG ada di dalam p-radiobutton / p-checkbox
            const lb = pc.querySelector('label');
            const tl = lb ? bersih(lb.textContent, 40) : '';
            if (tl) return tl;
        }
        const r = (pc || el).getBoundingClientRect(), tinggi = Math.max(1, r.height);
        const sejajar = c => (Math.min(r.bottom, c.y2) - Math.max(r.top, c.y1)) > 0.4 * Math.min(tinggi, Math.max(1, c.y2 - c.y1));
        const radioAtauCek = radioAtauCek0;
        let terbaik = null, jarak = 1e9;
        teks.forEach(c => {
            if (!sejajar(c)) return;
            const d = radioAtauCek ? c.x1 - r.right : r.left - c.x2;
            if (d >= -6 && d < (radioAtauCek ? 160 : 320) && d < jarak) { jarak = d; terbaik = c; }
        });
        if (terbaik) return terbaik.t;
        if (!radioAtauCek) {
            teks.forEach(c => {
                const d = r.top - c.y2;
                if (d >= -4 && d < 40 && c.x1 <= r.right && c.x2 >= r.left && d < jarak) { jarak = d; terbaik = c; }
            });
        }
        return terbaik ? terbaik.t : '';
    }
    function komponen(el) { let p = el; while (p && p.tagName) { if (/^P-/i.test(p.tagName)) return p.tagName.toLowerCase(); p = p.parentElement; } return ''; }
    function dokumenDokumen() {
        const daftar = [document];
        document.querySelectorAll('iframe, frame').forEach(f => { try { if (f.contentDocument && f.contentDocument.body) daftar.push(f.contentDocument); } catch (e) { /* beda origin */ } });
        return daftar;
    }
    function pindai() {
        const hasil = { url: location.pathname, judul: document.title, waktu: new Date().toISOString(), isian: [], tombol: [], tajuk: [], kolomTabel: [], opsiTerbuka: [] };
        dokumenDokumen().forEach((doc, i) => {
            const teks = kumpulTeks(doc);
            doc.querySelectorAll('input, select, textarea').forEach(el => {
                if (!terlihat(el) || el.type === 'hidden' || el.type === 'password') return;
                const kpEl = komponenEl(el), r = (kpEl || el).getBoundingClientRect(), kp = komponen(el);
                const d = { bingkai: i, tag: el.tagName.toLowerCase(), tipe: el.type || '', komponen: kp, label: labelGeo(el, teks),
                    x: Math.round(r.left), y: Math.round(r.top), readonly: !!el.readOnly, disabled: !!el.disabled,
                    placeholder: el.placeholder || '', kelas: bersih(el.getAttribute('class'), 50) };
                if (el.name) d.name = el.name;
                if (el.type === 'radio' || el.type === 'checkbox') d.dipilih = !!el.checked;
                else if (kp === 'p-dropdown' || kp === 'p-autocomplete') { const w = el.closest(kp); d.tampil = bersih(w && w.textContent, 50); }
                if (el.tagName === 'SELECT') d.opsi = [...el.options].slice(0, 40).map(o => bersih(o.text, 50));
                hasil.isian.push(d);
            });
            doc.querySelectorAll('button, input[type=button], input[type=submit], [role=button]').forEach(el => {
                if (!terlihat(el)) return;
                const t = bersih(el.textContent || el.value, 40);
                if (t && t !== 'ui-btn') { const r = el.getBoundingClientRect(); hasil.tombol.push({ bingkai: i, teks: t, x: Math.round(r.left), y: Math.round(r.top), dialog: !!el.closest('.ui-dialog') }); }
            });
            doc.querySelectorAll('h1,h2,h3,legend,.ui-panel-title,.ui-fieldset-legend,.ui-dialog-title').forEach(el => { if (terlihat(el)) hasil.tajuk.push(bersih(el.textContent, 60)); });
            doc.querySelectorAll('th').forEach(el => { if (terlihat(el)) { const t = bersih(el.textContent, 40); if (t && !hasil.kolomTabel.includes(t)) hasil.kolomTabel.push(t); } });
            doc.querySelectorAll('.ui-dropdown-items li, .ui-autocomplete-items li, .ui-listbox-item, p-dropdownitem li').forEach(el => { if (terlihat(el)) hasil.opsiTerbuka.push(bersih(el.textContent, 70)); });
        });
        hasil.isian.sort((p, q) => (p.y - q.y) || (p.x - q.x));
        return hasil;
    }
    const tunggu = ms => new Promise(r => setTimeout(r, ms));
    async function pindaiDenganOpsi() {
        const hasil = pindai();
        const daftar = [...document.querySelectorAll('p-dropdown')].filter(p => terlihat(p));
        let n = 0;
        for (const p of daftar) {
            const inp = p.querySelector('input'); if (inp && inp.disabled) continue;
            const kotak = p.querySelector('.ui-dropdown') || p;
            const r = p.getBoundingClientRect();
            const d = hasil.isian.find(i => i.komponen === 'p-dropdown' && Math.abs(i.x - Math.round(r.left)) <= 2 && Math.abs(i.y - Math.round(r.top)) <= 2);
            try {
                kotak.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                await tunggu(350);
                const item = [...document.querySelectorAll('.ui-dropdown-panel .ui-dropdown-items li, .ui-dropdown-items li')].filter(terlihat).map(li => bersih(li.textContent, 70));
                if (d) d.opsi = item.slice(0, 60);
                n++;
                kotak.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));   // tutup
                await tunggu(120);
            } catch (e) { if (d) d.opsi = ['(gagal dibaca: ' + e.message + ')']; }
        }
        document.body.click();
        hasil.dropdownDibaca = n;
        return hasil;
    }
    function tampilkan() {
        let json;
        try { json = JSON.stringify(pindai(), null, 1); } catch (e) { json = 'Gagal memindai: ' + e.message; }
        const lama = document.getElementById('sk-pemindai'); if (lama) lama.remove();
        const w = document.createElement('div'); w.id = 'sk-pemindai';
        w.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px';
        const kotak = document.createElement('div');
        kotak.style.cssText = 'background:#fff;border-radius:12px;padding:16px;width:min(760px,95vw);font:13px sans-serif;color:#111';
        const jd = document.createElement('b'); jd.textContent = 'Struktur form SAKTI (tanpa isian yang Anda ketik). Salin, lalu tempel ke Claude.';
        const ta = document.createElement('textarea'); ta.style.cssText = 'width:100%;height:320px;margin-top:8px;font:11px monospace'; ta.value = json;
        const baris = document.createElement('div'); baris.style.cssText = 'text-align:right;margin-top:8px';
        const bs = document.createElement('button'); bs.textContent = 'Salin'; bs.style.cssText = 'padding:6px 14px;background:#0071e3;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        const bt = document.createElement('button'); bt.textContent = 'Tutup'; bt.style.cssText = 'padding:6px 14px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer';
        bs.onclick = () => { ta.select(); try { document.execCommand('copy'); bs.textContent = 'Tersalin'; } catch (e) { } };
        bt.onclick = () => w.remove();
        const bo = document.createElement('button'); bo.textContent = 'Baca opsi dropdown'; bo.title = 'Membuka tiap dropdown sebentar untuk membaca pilihannya (tanpa memilih apa pun)';
        bo.style.cssText = 'padding:6px 14px;background:#16a34a;color:#fff;border:0;border-radius:8px;margin-right:6px;cursor:pointer';
        bo.onclick = async () => { bo.disabled = true; bo.textContent = 'Membaca…'; try { ta.value = JSON.stringify(await pindaiDenganOpsi(), null, 1); } catch (e) { ta.value = 'Gagal: ' + e.message; } bo.textContent = 'Selesai'; ta.select(); };
        baris.append(bo, bs, bt); kotak.append(jd, ta, baris); w.append(kotak); document.body.appendChild(w); ta.select();
    }
    try { chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'buka-pemindai') tampilkan(); }); } catch (e) { }
    const tb = document.createElement('button');
    tb.textContent = 'SiMAB: salin struktur form';
    tb.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483000;padding:5px 10px;font:11px sans-serif;background:#0071e3;color:#fff;border:0;border-radius:8px;opacity:.85;cursor:pointer';
    tb.onclick = tampilkan;
    if (document.body) document.body.appendChild(tb);
})();
