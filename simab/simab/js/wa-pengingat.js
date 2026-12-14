/**
 * Popup "Kirim pengingat WhatsApp" per nomor ST (admin kantor & superadmin).
 * Dipakai dari Daftar Kegiatan (tombol WhatsApp di menu aksi) dan halaman Pengingat LPT.
 * Data & pengiriman lewat RPC supabase-pengingat-lpt.sql; pesan masuk ke antrean wa_outbox (bot Ayyubi).
 * Pakai: waPengingatBuka({ st: ['ST-2209/KNL.1401/2026'], nip: '1989...' /* opsional: hanya orang ini dicentang *\/ })
 */
(function () {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const boleh = () => localStorage.getItem('superadmin') === '1' || localStorage.getItem('superadminMode') === '1' || localStorage.getItem('admin') === '1';
    const telp = n => { const s = String(n || '').replace(/\D/g, ''); return s ? s.slice(0, 4) + '••••' + s.slice(-3) : ''; };
    const tgl = t => /^\d{4}-\d{2}-\d{2}/.test(String(t || '')) ? String(t).slice(0, 10).split('-').reverse().join('-') : '';
    const SUDAH = ['LPT', 'Terbayar', 'Selesai'];

    const JENIS = {
        lpt: { nama: 'LPT belum dilengkapi', isi: 'Yth. {nama},\n\nJarwo mengingatkan, perjalanan dinas berikut belum tercatat LPT-nya:\n\n{daftar}\nMohon segera dilengkapi di e-Perjadin masing-masing, dan ingatkan rekan setim Anda untuk mengirim di e-Perjadin.\n\n_🤖 Pesan otomatis dari Jarwo (Bot SiMAB)._' },
        dokumen: { nama: 'Dokumen pendukung kurang', isi: 'Yth. {nama},\n\nJarwo mengingatkan, dokumen pendukung perjalanan dinas berikut masih kurang:\n\n{daftar}\nMohon dilengkapi (mis. tiket, boarding pass, bukti penginapan) dan diunggah di e-Perjadin.\n\n_🤖 Pesan otomatis dari Jarwo (Bot SiMAB)._' },
        bebas: { nama: 'Pesan bebas', isi: 'Yth. {nama},\n\n{daftar}\n_🤖 Pesan otomatis dari Jarwo (Bot SiMAB)._' }
    };

    function css() {
        if (document.getElementById('wapg-css')) return;
        const s = document.createElement('style'); s.id = 'wapg-css';
        s.textContent = `#wapg{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px}
        #wapg .bx{background:#fff;border-radius:18px;width:min(760px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3);font-size:13px;color:#1d1d1f}
        #wapg .hd{padding:16px 20px;border-bottom:1px solid #eef0f3;display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:16px}
        #wapg .bd{padding:14px 20px;overflow:auto;min-height:0}
        #wapg .ft{padding:12px 20px;border-top:1px solid #eef0f3;display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap}
        #wapg .st{border:1px solid #e5e7eb;border-radius:12px;margin-bottom:10px;overflow:hidden}
        #wapg .st>.h{background:#f5f7fa;padding:9px 12px;display:flex;gap:8px;align-items:flex-start}
        #wapg .st .o{display:flex;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid #f0f1f4;flex-wrap:wrap}
        #wapg .o .n{flex:1;min-width:160px}
        #wapg .pl{display:inline-block;padding:2px 9px;border-radius:9999px;font-size:11.5px;font-weight:600;white-space:nowrap}
        #wapg .ok{background:#dcfce7;color:#166534}#wapg .am{background:#fef3c7;color:#92400e}#wapg .rd{background:#fee2e2;color:#991b1b}#wapg .gy{background:#e5e7eb;color:#374151}
        #wapg .b{height:36px;border-radius:10px;padding:0 14px;font-weight:600;cursor:pointer;border:1px solid #d2d2d7;background:#fff;color:#1d1d1f}
        #wapg .b.g{background:#16a34a;border-color:#16a34a;color:#fff}#wapg .b:disabled{opacity:.5;cursor:default}
        #wapg textarea,#wapg select{width:100%;border:1px solid #d2d2d7;border-radius:10px;padding:8px 10px;font-size:13px;background:#fff}
        #wapg textarea{min-height:150px;font-family:inherit}
        #wapg .pv{background:#ecfdf5;border-radius:10px;padding:10px 12px;white-space:pre-wrap;font-size:12.5px}`;
        document.head.appendChild(s);
    }

    async function buka(opsi) {
        opsi = opsi || {};
        if (!boleh()) { alert('Fitur ini hanya untuk admin dan superadmin.'); return; }
        const stList = [...new Set((opsi.st || []).filter(Boolean))];
        if (!stList.length) { alert('Nomor ST tidak ditemukan pada kegiatan ini.'); return; }
        css();
        const kantor = (window.getKantorAktif && window.getKantorAktif()) || localStorage.getItem('kantor') || '';
        const tahun = await getTahunAktif();
        const { data, error } = await sb.rpc('pengingat_lpt_st', { p_kantor: kantor, p_tahun: tahun, p_st: stList });
        if (error) { alert('Gagal memuat: ' + error.message + (/does not exist|Could not find/i.test(error.message) ? '\n(jalankan supabase-pengingat-lpt.sql dulu)' : '')); return; }
        if (!(data || []).length) { alert('Tidak ada data untuk nomor ST tersebut.'); return; }

        // kelompokkan: ST -> orang
        const grup = new Map();
        for (const r of data) {
            const g = grup.get(r.st) || { st: r.st, tujuan: r.tujuan, mulai: r.mulai, selesai: r.selesai, orang: new Map() };
            const kunci = r.nip || 'x:' + r.pelaksana;
            const o = g.orang.get(kunci) || { kunci, nip: r.nip, nama: r.nama || r.pelaksana, no_wa: r.no_wa, ver: r.terverifikasi, terakhir: r.terakhir, hari: 0, belum: false };
            if (!SUDAH.includes(r.status)) o.belum = true;
            o.hari = Math.max(o.hari, r.hari || 0);
            g.orang.set(kunci, o); grup.set(r.st, g);
        }
        const daftar = [...grup.values()];
        const dipilih = new Set();   // "st|kunci"
        for (const g of daftar) for (const o of g.orang.values()) {
            const layak = !!(o.nip && o.no_wa);
            if (layak && (opsi.nip ? o.nip === opsi.nip : o.belum)) dipilih.add(g.st + '|' + o.kunci);
        }

        const old = document.getElementById('wapg'); if (old) old.remove();
        const el = document.createElement('div'); el.id = 'wapg';
        el.innerHTML = `<div class="bx"><div class="hd"><span><i class="fa-brands fa-whatsapp" style="color:#16a34a"></i> Kirim pengingat WhatsApp</span><button class="b" data-x style="height:30px">✕</button></div>
            <div class="bd"><div id="wapg-st"></div>
            <div style="margin:12px 0 6px;font-weight:600">Jenis pesan</div>
            <select id="wapg-jenis">${Object.entries(JENIS).map(([k, v]) => `<option value="${k}">${esc(v.nama)}</option>`).join('')}</select>
            <div style="margin:10px 0 4px;color:#6e6e73">Isi pesan (boleh disunting). <b>{nama}</b> diganti nama penerima, <b>{daftar}</b> diganti daftar ST pilihannya.</div>
            <textarea id="wapg-pesan"></textarea>
            <div style="margin:10px 0 4px;color:#6e6e73" id="wapg-pvj">Contoh pesan</div><div class="pv" id="wapg-pv"></div></div>
            <div class="ft"><span id="wapg-n" style="margin-right:auto;color:#6e6e73"></span><button class="b" data-x>Batal</button><button class="b g" id="wapg-kirim"><i class="fa-brands fa-whatsapp"></i> Kirim</button></div></div>`;
        document.body.appendChild(el);
        const q = s => el.querySelector(s);
        let disunting = false;
        q('#wapg-pesan').value = JENIS.lpt.isi;

        const item = () => {   // nip -> [st]
            const m = new Map();
            for (const k of dipilih) { const [st, kunci] = k.split('|'); const g = grup.get(st), o = g && g.orang.get(kunci); if (!o || !o.nip) continue; (m.get(o.nip) || m.set(o.nip, { nip: o.nip, nama: o.nama, st: [] }).get(o.nip)).st.push(st); }
            return [...m.values()];
        };
        const segar = () => {
            q('#wapg-st').innerHTML = daftar.map(g => {
                const orang = [...g.orang.values()];
                const layak = orang.filter(o => o.nip && o.no_wa);
                const semua = layak.length && layak.every(o => dipilih.has(g.st + '|' + o.kunci));
                return `<div class="st"><div class="h"><input type="checkbox" data-st="${esc(g.st)}" ${semua ? 'checked' : ''} ${layak.length ? '' : 'disabled'} style="margin-top:3px"><div><b>${esc(g.st)}</b><div style="color:#6e6e73">${esc(g.tujuan || '-')} · ${esc(tgl(g.mulai))}${g.selesai && g.selesai !== g.mulai ? ' s.d. ' + esc(tgl(g.selesai)) : ''}</div></div></div>` +
                    orang.map(o => {
                        const ok = !!(o.nip && o.no_wa), c = dipilih.has(g.st + '|' + o.kunci);
                        const stat = o.belum ? `<span class="pl rd">belum LPT${o.hari > 0 ? ', ' + o.hari + ' hari' : ''}</span>` : '<span class="pl ok">LPT/selesai</span>';
                        const wa = !o.nip ? '<span class="pl gy">nama tidak cocok ke pegawai</span>' : o.no_wa ? `<span class="pl ${o.ver ? 'ok' : 'am'}">${o.ver ? 'terverifikasi' : 'diisi admin'}</span> <span style="color:#6e6e73">${esc(telp(o.no_wa))}</span>` : '<span class="pl rd">belum ada nomor</span>';
                        const baru = o.terakhir && Date.now() - new Date(o.terakhir).getTime() < 24 * 3600e3 ? `<div style="color:#b45309;font-size:11.5px">⚠ sudah diingatkan ${esc(new Date(o.terakhir).toLocaleString('id-ID'))}</div>` : '';
                        return `<div class="o"><input type="checkbox" data-o="${esc(g.st + '|' + o.kunci)}" ${c ? 'checked' : ''} ${ok ? '' : 'disabled'}><div class="n"><b>${esc(o.nama)}</b>${baru}</div>${stat}<div>${wa}</div></div>`;
                    }).join('') + '</div>';
            }).join('');
            const it = item(); q('#wapg-n').textContent = it.length ? it.length + ' penerima dipilih' : 'Belum ada penerima dipilih';
            q('#wapg-kirim').disabled = !it.length; q('#wapg-kirim').innerHTML = '<i class="fa-brands fa-whatsapp"></i> Kirim ke ' + it.length + ' orang';
            const c1 = it[0];
            q('#wapg-pvj').textContent = c1 ? 'Contoh pesan untuk ' + c1.nama : 'Contoh pesan';
            q('#wapg-pv').textContent = q('#wapg-pesan').value.replace(/\{nama\}/g, c1 ? c1.nama : '(nama)').replace(/\{daftar\}/g, c1 ? c1.st.map(s => '- ' + s + ' - ' + ((grup.get(s) || {}).tujuan || '-') + (grup.get(s) && grup.get(s).selesai ? ' (selesai ' + tgl(grup.get(s).selesai) + ')' : '') + '\n').join('') : '- (daftar ST)\n');
        };
        el.addEventListener('change', e => {
            const t = e.target;
            if (t.dataset.o) { t.checked ? dipilih.add(t.dataset.o) : dipilih.delete(t.dataset.o); }
            else if (t.dataset.st) { const g = grup.get(t.dataset.st); for (const o of g.orang.values()) if (o.nip && o.no_wa) { const k = g.st + '|' + o.kunci; t.checked ? dipilih.add(k) : dipilih.delete(k); } }
            else if (t.id === 'wapg-jenis') { if (!disunting || confirm('Ganti jenis pesan akan menimpa isi yang sudah Anda sunting. Lanjutkan?')) { q('#wapg-pesan').value = JENIS[t.value].isi; disunting = false; } else { t.value = t.dataset.v || 'lpt'; return; } t.dataset.v = t.value; }
            segar();
        });
        q('#wapg-pesan').addEventListener('input', () => { disunting = true; segar(); });
        el.addEventListener('click', e => { if (e.target.dataset && e.target.dataset.x !== undefined || e.target === el) el.remove(); });
        q('#wapg-kirim').onclick = async () => {
            const it = item(); if (!it.length) return;
            if (!confirm('Kirim pengingat WhatsApp ke ' + it.length + ' orang?')) return;
            const b = q('#wapg-kirim'); b.disabled = true; b.textContent = 'Mengirim…';
            const { data: h, error: er } = await sb.rpc('pengingat_lpt_kirim_pilihan', { p_kantor: kantor, p_tahun: tahun, p_item: it.map(x => ({ nip: x.nip, st: x.st })), p_pesan: q('#wapg-pesan').value, p_jenis: q('#wapg-jenis').value });
            if (er) { alert('Gagal: ' + er.message); segar(); return; }
            el.remove();
            const msg = h.diantrekan + ' pesan masuk antrean WhatsApp' + (h.gagal ? ' · ' + h.gagal + ' gagal: ' + (h.masalah || []).join('; ') : '');
            if (window.showToast) showToast(msg); else alert(msg);
            if (window.pgMuat) window.pgMuat();
        };
        segar();
    }
    window.waPengingatBuka = buka;
    window.waPengingatBoleh = boleh;
})();
