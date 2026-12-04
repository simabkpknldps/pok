/**
 * "Mini WhatsApp" superadmin: kiri daftar nomor yang chat ke bot, kanan riwayat pesan
 * (pesan masuk, balasan Bot SiMAB, balasan Superadmin). Membalas dari sini membuat bot diam 1 jam
 * untuk nomor itu; ketik "bot on" di kotak balasan (atau tombol Aktifkan bot) untuk menyalakannya lagi.
 * Data lewat RPC wa_* di supabase-pengingat-lpt.sql (hanya superadmin).
 */
(function () {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const boleh = () => localStorage.getItem('superadmin') === '1' || localStorage.getItem('superadminMode') === '1';
    const telp = n => { const s = String(n || '').replace(/\D/g, ''); return s.length > 7 ? s.slice(0, 4) + '••••' + s.slice(-3) : s; };
    const jam = t => { const d = new Date(t), h = new Date(); return d.toDateString() === h.toDateString() ? d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); };
    const sisa = t => { const m = Math.max(0, Math.ceil((new Date(t) - Date.now()) / 60000)); return m + ' menit'; };
    let daftar = [], aktif = null, timer = null, sedangKirim = false;
    // ---- penanda "belum dibaca" (per browser): pesan masuk yang lebih baru dari saat percakapan itu terakhir dibuka ----
    const KB = 'waChatBaca';
    const bacaPeta = () => { try { return JSON.parse(localStorage.getItem(KB) || '{}'); } catch (e) { return {}; } };
    const simpanPeta = o => { try { localStorage.setItem(KB, JSON.stringify(o)); } catch (e) { } };
    const dasar = () => { const m = bacaPeta(); if (!m._dasar) { m._dasar = new Date().toISOString(); simpanPeta(m); } return m._dasar; };
    const tandaiBaca = no => { const m = bacaPeta(); m[no] = new Date().toISOString(); simpanPeta(m); };
    let masuk = [];   // [{no_wa, waktu}]
    const belumBaca = no => { const m = bacaPeta(), t = new Date(m[no] || m._dasar || dasar()).getTime(); return masuk.filter(x => x.no_wa === no && new Date(x.waktu).getTime() > t).length; };
    const totalBelum = () => { const m = bacaPeta(), d = new Date(m._dasar || dasar()).getTime(); return masuk.filter(x => new Date(x.waktu).getTime() > new Date(m[x.no_wa] || d).getTime()).length; };
    function lencana() {
        const n = totalBelum(), teks = n > 99 ? '99+' : String(n);
        const f = document.getElementById('wac-fab');
        if (f) { let b = f.querySelector('.wac-bd'); if (!n) { b && b.remove(); } else { if (!b) { b = document.createElement('span'); b.className = 'wac-bd'; f.appendChild(b); } b.textContent = teks; } }
        document.querySelectorAll('[data-wac-bd]').forEach(el => { el.textContent = n ? teks : ''; el.style.display = n ? 'inline-block' : 'none'; });
    }
    async function muatMasuk() {
        if (!boleh()) return;
        const { data, error } = await sb.rpc('wa_masuk_ringkas');
        if (!error) { masuk = data || []; lencana(); const el = document.getElementById('wac'); if (el && !el.querySelector('.kiri .kosong')) gambarDaftar(el); }
    }

    function css() {
        if (document.getElementById('wac-css')) return;
        const s = document.createElement('style'); s.id = 'wac-css';
        s.textContent = `#wac{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;font-size:13px;color:#1d1d1f}
        #wac .bx{background:#fff;border-radius:18px;width:min(960px,100%);height:min(680px,92vh);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3)}
        #wac .hd{padding:12px 18px;border-bottom:1px solid #eef0f3;display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:15px}
        #wac .bd{flex:1;display:flex;min-height:0}
        #wac .kiri{width:290px;border-right:1px solid #eef0f3;overflow:auto;flex-shrink:0}
        #wac .kanan{flex:1;display:flex;flex-direction:column;min-width:0}
        #wac .it{padding:10px 14px;border-bottom:1px solid #f3f4f6;cursor:pointer}
        #wac .it:hover{background:#f7f8fa}#wac .it.on{background:#e8f0fe}
        #wac .it .n{display:flex;justify-content:space-between;gap:6px;font-weight:600}
        #wac .it .p{color:#6e6e73;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #wac .it .t{color:#6e6e73;font-size:11px;font-weight:400;white-space:nowrap}
        #wac .kh{padding:10px 16px;border-bottom:1px solid #eef0f3;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
        #wac .ps{flex:1;overflow:auto;padding:14px 16px;background:#efeae2;display:flex;flex-direction:column;gap:6px}
        #wac .g{max-width:78%;padding:7px 10px;border-radius:10px;white-space:pre-wrap;word-break:break-word;box-shadow:0 1px 1px rgba(0,0,0,.08)}
        #wac .g .tg{display:block;font-size:10.5px;font-weight:700;margin-bottom:2px}
        #wac .g .w{display:block;font-size:10px;color:#6e6e73;text-align:right;margin-top:2px}
        #wac .masuk{align-self:flex-start;background:#fff}
        #wac .bot{align-self:flex-end;background:#d9fdd3}#wac .bot .tg{color:#0f766e}
        #wac .superadmin{align-self:flex-end;background:#dbeafe}#wac .superadmin .tg{color:#1d4ed8}
        #wac .sistem{align-self:center;background:#fef3c7;color:#92400e;font-size:11.5px;padding:3px 10px;border-radius:9999px}
        #wac .ft{padding:10px 12px;border-top:1px solid #eef0f3;display:flex;gap:8px;align-items:flex-end}
        #wac textarea{flex:1;border:1px solid #d2d2d7;border-radius:10px;padding:8px 10px;font:inherit;resize:none;height:40px;max-height:110px}
        #wac .b{height:34px;border-radius:9px;padding:0 12px;font-weight:600;cursor:pointer;border:1px solid #d2d2d7;background:#fff;color:#1d1d1f;white-space:nowrap}
        #wac .b.g2{background:#2563eb;border-color:#2563eb;color:#fff;height:40px}#wac .b:disabled{opacity:.5;cursor:default}
        #wac .pl{display:inline-block;padding:2px 9px;border-radius:9999px;font-size:11.5px;font-weight:600}
        #wac .ok{background:#dcfce7;color:#166534}#wac .am{background:#fef3c7;color:#92400e}
        #wac .it .bd{display:inline-block;min-width:18px;padding:0 5px;border-radius:9999px;background:#dc2626;color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:18px}
        #wac .kosong{margin:auto;color:#6e6e73;text-align:center;padding:20px}
        #wac [data-kembali]{display:none}
        @media(max-width:640px){#wac [data-kembali]{display:inline-block}#wac .kiri{width:100%}#wac .bd.dlm .kiri{display:none}#wac .bd:not(.dlm) .kanan{display:none}}`;
        document.head.appendChild(s);
    }

    async function muatDaftar(el) {
        const { data, error } = await sb.rpc('wa_percakapan_daftar');
        if (error) { el.querySelector('.kiri').innerHTML = `<div class="kosong">Gagal memuat: ${esc(error.message)}${/does not exist|Could not find/i.test(error.message) ? '<br>(jalankan supabase-pengingat-lpt.sql dulu)' : ''}</div>`; return; }
        daftar = data || [];
        gambarDaftar(el);
    }
    function gambarDaftar(el) {
        const k = el.querySelector('.kiri');
        if (!daftar.length) { k.innerHTML = '<div class="kosong">Belum ada percakapan tercatat.<br><small>Hanya pesan pribadi dari pegawai yang nomornya terdaftar.</small></div>'; return; }
        k.innerHTML = daftar.map(d => `<div class="it ${d.no_wa === aktif ? 'on' : ''}" data-no="${esc(d.no_wa)}"><div class="n"><span>${esc(d.nama || 'Tidak dikenal')}</span><span class="t">${belumBaca(d.no_wa) ? `<span class="bd">${belumBaca(d.no_wa)}</span> ` : ''}${esc(jam(d.terakhir))}</span></div><div class="p">${d.diam_sampai ? '🔕 ' : ''}${d.arah_terakhir === 'bot' ? 'Bot: ' : d.arah_terakhir === 'superadmin' ? 'Anda: ' : ''}${esc(d.pesan_terakhir)}</div><div class="t">${esc(telp(d.no_wa))}</div></div>`).join('');
    }
    async function muatPesan(el, turunkan) {
        if (!aktif) return;
        const { data, error } = await sb.rpc('wa_percakapan_pesan', { p_no: aktif, p_limit: 200 });
        if (error) { el.querySelector('.ps').innerHTML = `<div class="kosong">${esc(error.message)}</div>`; return; }
        const ps = el.querySelector('.ps');
        const bawah = turunkan || ps.scrollHeight - ps.scrollTop - ps.clientHeight < 60;
        const lbl = { masuk: '', bot: 'Bot SiMAB', superadmin: 'Superadmin' };
        ps.innerHTML = (data || []).map(m => m.arah === 'sistem' ? `<div class="sistem">${esc(m.pesan)} · ${esc(jam(m.waktu))}</div>` :
            `<div class="g ${esc(m.arah)}">${lbl[m.arah] ? `<span class="tg">${lbl[m.arah]}</span>` : ''}${esc(m.pesan)}<span class="w">${esc(jam(m.waktu))}</span></div>`).join('') || '<div class="kosong">Belum ada pesan.</div>';
        if (bawah) ps.scrollTop = ps.scrollHeight;
    }
    function kepala(el) {
        const d = daftar.find(x => x.no_wa === aktif);
        el.querySelector('.kh').innerHTML = d ? `<div><button class="b" data-kembali style="margin-right:6px">←</button><b>${esc(d.nama || 'Tidak dikenal')}</b><div style="color:#6e6e73;font-size:11.5px">${esc(telp(d.no_wa))}${d.nip ? ' · ' + esc(d.nip) : ''}</div></div>
            <div style="display:flex;gap:8px;align-items:center">${d.diam_sampai ? `<span class="pl am">🔕 Bot diam ${esc(sisa(d.diam_sampai))} lagi</span><button class="b" data-boton>Aktifkan bot</button>` : '<span class="pl ok">Bot aktif</span><button class="b" data-botoff>Diamkan 1 jam</button>'}</div>` : '';
        el.querySelector('.ft').style.display = d ? '' : 'none';
    }
    async function pilih(el, no) {
        aktif = no; tandaiBaca(no); lencana(); el.querySelector('.bd').classList.add('dlm');
        gambarDaftar(el); kepala(el); await muatPesan(el, true);
    }
    async function segarkan(el) { await muatMasuk(); if (aktif) tandaiBaca(aktif); lencana(); await muatDaftar(el); if (aktif) { kepala(el); await muatPesan(el, false); } }

    async function kirim(el) {
        if (sedangKirim || !aktif) return;
        const ta = el.querySelector('textarea'), teks = ta.value.trim(); if (!teks) return;
        sedangKirim = true;
        try {
            if (/^bot\s*on$/i.test(teks)) {
                const { error } = await sb.rpc('wa_bot_atur', { p_no: aktif, p_aktif: true });
                if (error) throw error;
            } else {
                const { error } = await sb.rpc('wa_superadmin_balas', { p_no: aktif, p_pesan: teks });
                if (error) throw error;
            }
            ta.value = ''; ta.style.height = '40px';
            await segarkan(el); const ps = el.querySelector('.ps'); ps.scrollTop = ps.scrollHeight;
        } catch (e) { alert('Gagal: ' + e.message); }
        sedangKirim = false;
    }

    async function buka() {
        if (!boleh()) return;
        css(); aktif = null;
        document.getElementById('wac')?.remove(); clearInterval(timer);
        const el = document.createElement('div'); el.id = 'wac';
        el.innerHTML = `<div class="bx"><div class="hd"><span><i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> Percakapan bot WhatsApp <span style="font-size:11px;background:#e0e7ff;color:#3730a3;border-radius:9999px;padding:1px 8px;font-weight:600">superadmin</span></span><div style="display:flex;gap:6px"><button class="b" data-muat>Muat ulang</button><button class="b" data-x>✕</button></div></div>
            <div class="bd"><div class="kiri"><div class="kosong">Memuat…</div></div>
            <div class="kanan"><div class="kh"></div><div class="ps"><div class="kosong">Pilih nomor di sebelah kiri.<br><small>Membalas dari sini membuat bot diam 1 jam untuk nomor itu. Ketik <b>bot on</b> untuk mengaktifkannya lagi.</small></div></div>
            <div class="ft" style="display:none"><textarea placeholder="Balas sebagai Superadmin… (Enter kirim, Shift+Enter baris baru)"></textarea><button class="b g2" data-kirim>Kirim</button></div></div></div></div>`;
        document.body.appendChild(el);
        const tutup = () => { clearInterval(timer); el.remove(); };
        el.addEventListener('click', e => {
            const t = e.target;
            if (t === el || t.closest('[data-x]')) return tutup();
            if (t.closest('[data-muat]')) return segarkan(el);
            if (t.closest('[data-kirim]')) return kirim(el);
            if (t.closest('[data-kembali]')) { el.querySelector('.bd').classList.remove('dlm'); return; }
            if (t.closest('[data-boton]')) return sb.rpc('wa_bot_atur', { p_no: aktif, p_aktif: true }).then(() => segarkan(el));
            if (t.closest('[data-botoff]')) return sb.rpc('wa_bot_atur', { p_no: aktif, p_aktif: false }).then(() => segarkan(el));
            const it = t.closest('.it'); if (it) pilih(el, it.dataset.no);
        });
        const ta = el.querySelector('textarea');
        ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); kirim(el); } });
        ta.addEventListener('input', () => { ta.style.height = '40px'; ta.style.height = Math.min(110, ta.scrollHeight) + 'px'; });
        await muatDaftar(el);
        timer = setInterval(() => { if (!document.getElementById('wac')) return clearInterval(timer); if (!sedangKirim && document.activeElement !== ta) segarkan(el); }, 8000);
    }
    window.waChatBuka = buka; window.waChatLencana = () => { dasar(); muatMasuk(); };

    // Tombol melayang (superadmin saja): di atas tombol Jarwo; saat panel Jarwo terbuka, bergeser ke kiri tombol Jarwo.
    function fab() {
        if (!boleh() || document.getElementById('wac-fab')) return;
        const st = document.createElement('style');
        st.textContent = `#wac-fab{position:fixed;right:16px;bottom:84px;z-index:8999;width:56px;height:56px;border-radius:50%;border:0;background:#16a34a;color:#fff;font-size:28px;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:right .2s,bottom .2s}
        #wac-fab:hover{filter:brightness(1.08)}
        #wac-fab .wac-bd{position:absolute;top:-4px;right:-4px;min-width:22px;height:22px;padding:0 6px;border-radius:9999px;background:#dc2626;color:#fff;font-size:12px;font-weight:700;line-height:22px;text-align:center;box-shadow:0 0 0 2px #fff;font-family:system-ui,sans-serif}
        body:has(#jw-panel.open) #wac-fab{right:84px;bottom:16px}`;
        document.head.appendChild(st);
        const b = document.createElement('button');
        b.id = 'wac-fab'; b.title = 'Percakapan bot WhatsApp (superadmin)'; b.innerHTML = '<i class="fa-brands fa-whatsapp"></i>';
        b.onclick = buka;
        document.body.appendChild(b);
        muatMasuk(); setInterval(() => { if (document.visibilityState === 'visible') muatMasuk(); }, 30000);
    }
    const mulai = () => { fab(); setTimeout(fab, 1500); setTimeout(fab, 5000); };   // jaga-jaga flag superadmin terpasang setelah login
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulai); else mulai();
    window.waChatPasangFab = fab;
})();
