// Halaman login: popup "Info Perbendaharaan" dan chat "Coba Jarwo?" (tamu, maks 10 pesan, tanpa akses data SiMAB).
(function () {
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const css = document.createElement('style');
    css.textContent = `
    #lpOv{position:fixed;inset:0;z-index:100002;background:rgba(20,14,60,.45);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px}
    #lpOv .lp-box{width:100%;max-width:540px;max-height:86vh;display:flex;flex-direction:column;background:rgba(255,255,255,.96);border-radius:24px;box-shadow:0 30px 80px rgba(30,20,90,.45);overflow:hidden;color:#1d1d1f;animation:lpMasuk .22s ease-out}
    @keyframes lpMasuk{from{opacity:0;transform:translateY(12px) scale(.98)}to{opacity:1;transform:none}}
    #lpOv .lp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px 22px 16px;background:linear-gradient(135deg,#6a4cff 0%,#4d86e8 100%);color:#fff}
    #lpOv .lp-t{font-size:19px;font-weight:700}#lpOv .lp-s{font-size:12.5px;opacity:.88;margin-top:2px}
    #lpOv .lp-x{width:36px;height:36px;border:0;border-radius:10px;background:rgba(255,255,255,.18);color:#fff;font-size:22px;line-height:1;cursor:pointer}
    #lpOv .lp-x:hover{background:rgba(255,255,255,.3)}
    #lpOv .lp-body{overflow:auto;padding:10px 22px 14px;flex:1;min-height:0}
    #lpOv .lp-foot{padding:11px 22px;font-size:12px;color:#6e6e73;border-top:1px solid #ececf2;background:#fafafd}
    #lpOv .lp-g{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6a4cff;padding:14px 0 6px}
    #lpOv .lp-r{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #f0f0f6;font-size:13px;line-height:1.45}
    #lpOv .lp-tg{flex:0 0 74px;font-weight:700;color:#0a4bb5}
    #lpOv .lp-k{padding:10px 12px;border-radius:14px;background:#f4f2ff;margin:8px 0;font-size:13px}
    #lpOv .lp-k b{display:block;font-size:13.5px}#lpOv .lp-k small{display:block;color:#6e6e73;margin-top:4px}
    #lpOv .lp-ck{margin:4px 0 0 18px;padding:0;font-size:13px;line-height:1.5;color:#3a3a3c}
    #lpOv .lp-chat{display:flex;flex-direction:column;gap:10px;padding:6px 0}
    #lpOv .lp-m{max-width:86%;padding:9px 13px;border-radius:16px;font-size:13.5px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word}
    #lpOv .lp-m.u{align-self:flex-end;background:#0a62d6;color:#fff;border-bottom-right-radius:5px}
    #lpOv .lp-m.j{align-self:flex-start;background:#f0f1f8;color:#1d1d1f;border-bottom-left-radius:5px}
    #lpOv .lp-m.i{align-self:center;background:#fff6e6;color:#6d4a14;font-size:12.5px;text-align:center}
    #lpOv .lp-in{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #ececf2;background:#fff}
    #lpOv .lp-in input{flex:1;min-width:0;height:44px;border:1px solid #d3d6e3;border-radius:12px;padding:0 14px;font:inherit;font-size:14px;outline:0}
    #lpOv .lp-in input:focus{border-color:#0a62d6}
    #lpOv .lp-in button{height:44px;padding:0 18px;border:0;border-radius:12px;background:#0a62d6;color:#fff;font:inherit;font-weight:600;cursor:pointer}
    #lpOv .lp-in button:disabled,#lpOv .lp-in input:disabled{opacity:.55;cursor:not-allowed}`;
    document.head.appendChild(css);

    function buka(judul, sub, isiHtml, foot, opsi) {
        const lama = document.getElementById('lpOv'); if (lama) lama.remove();
        const ov = document.createElement('div'); ov.id = 'lpOv';
        ov.innerHTML = '<div class="lp-box" role="dialog" aria-modal="true" aria-label="' + esc(judul) + '"><div class="lp-head"><div><div class="lp-t">' + esc(judul) + '</div><div class="lp-s">' + esc(sub) + '</div></div><button type="button" class="lp-x" aria-label="Tutup">&times;</button></div><div class="lp-body">' + isiHtml + '</div>' + ((opsi && opsi.bawah) || '') + (foot ? '<div class="lp-foot">' + foot + '</div>' : '') + '</div>';
        const esk = (e) => { if (e.key === 'Escape') tutup(); };
        const tutup = () => { ov.remove(); document.removeEventListener('keydown', esk); };
        ov.addEventListener('click', (e) => { if (e.target === ov) tutup(); });
        ov.querySelector('.lp-x').addEventListener('click', tutup);
        document.addEventListener('keydown', esk);
        document.body.appendChild(ov);
        return ov;
    }

    // ---------- Info Perbendaharaan ----------
    async function bukaInfo() {
        const ov = buka('Info Perbendaharaan', 'Jadwal dan kabar terbaru', '<div style="padding:18px 0;color:#6e6e73;font-size:13px">Memuat…</div>', 'Info yang sama ada di menu Info Perbendaharaan setelah masuk.');
        const body = ov.querySelector('.lp-body');
        try {
            const r = await fetch(SUPABASE_URL + '/rest/v1/info_perbendaharaan?select=jenis,kelompok,urutan,label,judul,isi,sumber_url,dibuat_pada&order=urutan.asc,id.asc', { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }, signal: AbortSignal.timeout(10000) });
            if (!r.ok) throw new Error('x');
            const rows = await r.json();
            if (!Array.isArray(rows) || !rows.length) throw new Error('kosong');
            let h = '';
            const kabar = rows.filter(x => x.jenis === 'kabar').sort((a, b) => new Date(b.dibuat_pada) - new Date(a.dibuat_pada)).slice(0, 5);
            if (kabar.length) {
                h += '<div class="lp-g">Kabar terbaru</div>' + kabar.map(k => '<div class="lp-k"><b>' + esc(k.judul) + '</b>' + (k.isi ? esc(k.isi) : '') +
                    '<small>' + [esc(k.label), k.sumber_url && /^https?:\/\//i.test(k.sumber_url) ? '<a href="' + esc(k.sumber_url) + '" target="_blank" rel="noopener">Sumber</a>' : ''].filter(Boolean).join(' · ') + '</small></div>').join('');
            }
            const peta = {}, grup = [];
            rows.filter(x => x.jenis !== 'kabar').forEach(x => { if (!peta[x.kelompok]) { peta[x.kelompok] = { n: x.kelompok, j: x.jenis, it: [] }; grup.push(peta[x.kelompok]); } peta[x.kelompok].it.push(x); });
            grup.forEach(g => {
                h += '<div class="lp-g">' + esc(g.n.replace(/^Checklist: /, '')) + '</div>';
                h += g.j === 'checklist' ? '<ul class="lp-ck">' + g.it.map(i => '<li>' + esc(i.isi) + '</li>').join('') + '</ul>'
                    : g.it.map(i => '<div class="lp-r"><div class="lp-tg">' + esc(i.label) + '</div><div>' + esc(i.isi) + '</div></div>').join('');
            });
            body.innerHTML = h;
        } catch (e) {
            body.innerHTML = '<div style="padding:18px 0;color:#6e6e73;font-size:13px;line-height:1.6">Info belum bisa ditampilkan dari halaman ini. Masuk dulu, lalu buka menu <b>Info Perbendaharaan</b>.</div>';
        }
    }

    // ---------- Coba Jarwo (tamu) ----------
    const KUNCI = 'jarwoTamuRiwayat';
    const muatRiwayat = () => { try { const a = JSON.parse(sessionStorage.getItem(KUNCI) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const simpanRiwayat = (a) => { try { sessionStorage.setItem(KUNCI, JSON.stringify(a)); } catch (e) { } };

    const KUNCI_BLOK = 'jarwoTamuBlokirSampai';
    const blokirSampai = () => { try { return Number(localStorage.getItem(KUNCI_BLOK)) || 0; } catch (e) { return 0; } };
    const setBlokir = (ms) => { try { ms ? localStorage.setItem(KUNCI_BLOK, String(ms)) : localStorage.removeItem(KUNCI_BLOK); } catch (e) { } };
    const teksSisa = (ms) => { const m = Math.max(1, Math.ceil(ms / 60000)), j = Math.floor(m / 60), mm = m % 60; return ('dalam ' + (j ? j + ' jam ' : '') + (mm || !j ? mm + ' menit' : '')).trim(); };

    function bukaJarwo() {
        let riwayat = muatRiwayat();
        const bawah = '<form class="lp-in" id="lpForm" autocomplete="off"><input id="lpTeks" type="text" maxlength="600" placeholder="Tanya Jarwo sesuatu…" aria-label="Pesan untuk Jarwo"><button type="submit" id="lpKirim">Kirim</button></form>';
        const ov = buka('Jarwo', 'Asisten AI SiMAB · mode tamu', '<div class="lp-chat" id="lpChat"></div>', 'Untuk akses penuh silakan login', { bawah });
        const chat = ov.querySelector('#lpChat'), form = ov.querySelector('#lpForm'), teks = ov.querySelector('#lpTeks'), kirim = ov.querySelector('#lpKirim'), body = ov.querySelector('.lp-body');
        const tambah = (kelas, isi) => { const d = document.createElement('div'); d.className = 'lp-m ' + kelas; d.textContent = isi; chat.appendChild(d); body.scrollTop = body.scrollHeight; return d; };
        const pesanBatas = () => 'Batas 10 pertanyaan tercapai. Coba lagi ' + teksSisa(blokirSampai() - Date.now()) + ', atau login untuk akses penuh.';
        const kunci = (pesan) => { teks.disabled = true; kirim.disabled = true; if (pesan) tambah('i', pesan); };
        tambah('j', 'Halo, saya Jarwo. Silakan tanya apa saja yang umum. Untuk data SiMAB, masuk dulu ya.');
        riwayat.forEach(x => tambah(x.role === 'user' ? 'u' : 'j', x.content));
        if (blokirSampai() > Date.now()) kunci(pesanBatas()); else { setBlokir(0); teks.focus(); }
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const t = teks.value.trim(); if (!t || blokirSampai() > Date.now()) return;
            teks.value = ''; riwayat.push({ role: 'user', content: t }); tambah('u', t);
            kirim.disabled = true; teks.disabled = true;
            const tunggu = tambah('j', 'Jarwo mengetik…'); let lastSisa = null, lastDetik = 0;
            try {
                const r = await fetch(SUPABASE_URL + '/functions/v1/jarwo-tamu', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }, body: JSON.stringify({ pesan: riwayat }), signal: AbortSignal.timeout(40000) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok) { tunggu.remove(); riwayat.pop(); simpanRiwayat(riwayat); if (j.batas) { setBlokir(Date.now() + (Number(j.sisa_detik) || 18000) * 1000); kunci(j.error); } else { tambah('i', j.error || 'Jarwo sedang tidak bisa menjawab.'); teks.disabled = false; kirim.disabled = false; } return; }
                tunggu.textContent = j.jawaban || '(tidak ada jawaban)'; lastSisa = typeof j.sisa === 'number' ? j.sisa : null; lastDetik = Number(j.sisa_detik) || 0;
                riwayat.push({ role: 'assistant', content: j.jawaban || '' }); simpanRiwayat(riwayat);
            } catch (err) {
                tunggu.remove(); riwayat.pop(); simpanRiwayat(riwayat); tambah('i', 'Tidak bisa tersambung ke Jarwo. Coba lagi sebentar.');
            }
            body.scrollTop = body.scrollHeight;
            if (typeof lastSisa === 'number' && lastSisa <= 0) { setBlokir(Date.now() + (lastDetik || 18000) * 1000); kunci(pesanBatas()); }
            else { teks.disabled = false; kirim.disabled = false; teks.focus(); }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        const a = document.getElementById('btnInfoPb'); if (a) a.addEventListener('click', bukaInfo);
        const b = document.getElementById('cobaJarwo'); if (b) b.addEventListener('click', bukaJarwo);
    });
})();
