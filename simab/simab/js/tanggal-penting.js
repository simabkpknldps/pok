/**
 * Strip "Tanggal Penting" di Dashboard: jadwal dari tabel info_perbendaharaan (jenis 'jadwal'), 31 hari ke depan.
 * Label tanggal di tabel berupa teks bebas: "7 Des", "17-23 Des" (dipakai tanggal akhir), "25 Jan 27", "9 Okt 2026".
 * Dipanggil dari initDashboardPage setelah kartu digambar: window.renderTanggalPenting(container).
 */
(function () {
    const BLN = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, jun: 5, jul: 6, agu: 7, agt: 7, sep: 8, okt: 9, nov: 10, des: 11 };
    const NAMA = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const HARI = 86400000, JENDELA = 30;

    // "17-23 Des" -> tanggal 23 Des (tanpa jam); tidak terbaca -> null
    function parseTanggal(label, hariIni) {
        const m = String(label || '').trim().match(/^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s+([A-Za-z]{3,})\.?(?:\s+(\d{2,4}))?$/);
        if (!m) return null;
        const bln = BLN[m[3].slice(0, 3).toLowerCase()]; if (bln === undefined) return null;
        const hari = parseInt(m[2] || m[1], 10);
        let tahun = m[4] ? parseInt(m[4], 10) : hariIni.getFullYear();
        if (m[4] && tahun < 100) tahun += 2000;
        let d = new Date(tahun, bln, hari);
        if (!m[4] && d.getTime() < hariIni.getTime() - 180 * HARI) d = new Date(tahun + 1, bln, hari);
        return isNaN(d) ? null : d;
    }
    const sisaTeks = (n) => n <= 0 ? 'Hari ini' : n === 1 ? 'Besok' : n + ' hari lagi';

    function olah(rows, hariIni) {
        const t0 = hariIni.getTime(), peta = {};
        (rows || []).forEach(r => {
            const d = parseTanggal(r.label, hariIni); if (!d) return;
            const n = Math.round((d.getTime() - t0) / HARI);
            if (n < 0 || n > JENDELA) return;
            (peta[n] = peta[n] || { n, d, isi: [], kelompok: [] }).isi.push(String(r.isi || r.kelompok || '').trim());
            peta[n].kelompok.push(String(r.kelompok || ''));
        });
        return Object.values(peta).sort((a, b) => a.n - b.n);
    }

    function bangun(items, hariIni) {
        const dekat = items[0], merah = dekat.n <= 3;
        const warnaPil = merah ? 'var(--ios-red)' : 'var(--ios-blue)';
        const tglPendek = (d) => d.getDate() + ' ' + NAMA[d.getMonth()];
        const penanda = items.map((it, k) => {
            const kiri = (it.n / JENDELA) * 100, lane = k % 4, atas = lane % 2 === 0;
            const tinggi = lane < 2 ? 0 : 1;
            const c = it.n <= 3 ? 'var(--ios-red)' : (it.n >= 26 ? 'var(--ios-amber)' : 'var(--ios-blue)');
            const teks = it.isi[0] + (it.isi.length > 1 ? ' (+' + (it.isi.length - 1) + ')' : '');
            const pos = atas ? 'bottom:' + (tinggi ? 74 : 16) + 'px' : 'top:' + (tinggi ? 70 : 20) + 'px';
            return `<div title="${esc(tglPendek(it.d) + ': ' + it.isi.join(' · '))}" style="position:absolute;left:${kiri}%;top:118px;width:0">
                <span style="position:absolute;left:-6px;top:0;width:12px;height:12px;border-radius:50%;background:${c};border:2px solid var(--panel-bg-solid,#fff);box-shadow:0 0 0 1px ${c}"></span>
                <span style="position:absolute;left:-52px;width:104px;${pos};text-align:center;line-height:1.2"><b style="display:block;font-size:11px;color:${c}">${esc(tglPendek(it.d))}</b><span style="display:block;font-size:10.5px;color:var(--label-secondary);max-height:38px;overflow:hidden">${esc(teks)}</span></span></div>`;
        }).join('');
        return `<div class="ios-panel p-3.5" id="dash-tgl-penting" style="cursor:pointer" title="Buka Info Perbendaharaan">
            <div class="flex items-center gap-3 flex-wrap">
                <div class="text-sm font-semibold" style="color:var(--label)">Tanggal Penting</div>
                <div class="text-[12px]" style="color:var(--label-secondary)">dari Info Perbendaharaan</div>
                <div class="ml-auto text-[12.5px] font-semibold px-3 py-1 rounded-full" style="background:color-mix(in srgb, ${warnaPil} 14%, transparent);color:${warnaPil}">${sisaTeks(dekat.n)} · ${esc(tglPendek(dekat.d))} · ${esc(dekat.isi[0])}</div>
            </div>
            <div style="overflow-x:auto;padding:0 8px"><div style="position:relative;height:250px;min-width:760px;margin:8px 52px 0 52px">
                <div style="position:absolute;left:0;right:0;top:123px;height:4px;border-radius:2px;background:var(--divider)"></div>
                <div style="position:absolute;left:0;top:106px;width:2px;height:38px;background:var(--ios-blue)"></div>
                <div style="position:absolute;left:-24px;top:144px;width:48px;text-align:center;font-size:10.5px;font-weight:700;color:var(--ios-blue)">Hari ini</div>
                ${penanda}
                <style>@keyframes tpDenyut{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--ios-blue) 55%,transparent)}70%{box-shadow:0 0 0 9px transparent}100%{box-shadow:0 0 0 0 transparent}}@keyframes tpAyun{from{transform:rotate(-38deg)}to{transform:rotate(38deg)}}@keyframes tpBadan{from{transform:translateY(-.8px)}to{transform:translateY(.8px)}}</style>
                <span title="Posisi hari ini" style="position:absolute;left:-15px;top:109px;width:30px;height:30px;box-sizing:border-box;border-radius:50%;border:2.5px solid var(--ios-blue);background:var(--panel-bg-solid,#fff);display:flex;align-items:center;justify-content:center;pointer-events:none;animation:tpDenyut 1.8s ease-out infinite"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--ios-blue)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="overflow:visible;display:block;margin:0 auto"><g transform="translate(0.6 0.3)"><circle cx="14" cy="4.2" r="2" fill="var(--ios-blue)" stroke="none"/><path d="M13 8 L11.2 14.5"/><g style="transform-origin:13px 8.5px;animation:tpAyun .34s ease-in-out infinite alternate"><path d="M13 8.5 L9.5 11.5"/></g><g style="transform-origin:13px 8.5px;animation:tpAyun .34s ease-in-out infinite alternate-reverse"><path d="M13 8.5 L16.5 11.5"/></g><g style="transform-origin:11.2px 14.5px;animation:tpAyun .34s ease-in-out infinite alternate"><path d="M11.2 14.5 L14.5 19.5 L12.5 22"/></g><g style="transform-origin:11.2px 14.5px;animation:tpAyun .34s ease-in-out infinite alternate-reverse"><path d="M11.2 14.5 L8 19 L5.5 18.5"/></g></g></svg></span></div></div></div>`;
    }

    window.renderTanggalPenting = async function (container) {
        try {
            if (typeof window.dashKartuTampil === 'function' && !window.dashKartuTampil('tanggal')) return;
            if (new Date().getMonth() < 10) return;   // hanya periode akhir tahun: otomatis tampil November - Desember
            await waitSupabaseAuthReady();
            const { data, error } = await sb.from('info_perbendaharaan').select('kelompok,label,isi').eq('jenis', 'jadwal');
            if (error || !data) return;
            const h = new Date(); const hariIni = new Date(h.getFullYear(), h.getMonth(), h.getDate());
            const items = olah(data, hariIni);
            if (!items.length || !container.isConnected) return;
            const lama = container.querySelector('#dash-tgl-penting'); if (lama) lama.remove();
            const wrap = document.createElement('div'); wrap.innerHTML = bangun(items, hariIni);
            const el = wrap.firstElementChild;
            const sapa = container.querySelector('#dash-sapa');
            if (sapa) sapa.after(el); else container.prepend(el);   // di bawah sapaan; kalau tak ada sapaan, paling atas
            el.style.marginBottom = '1rem';
            el.onclick = () => { if (typeof navigate === 'function') navigate('info'); };
        } catch (e) { /* strip bersifat tambahan: gagal tidak mengganggu dashboard */ }
    };
    window.__tglPentingParse = parseTanggal;
})();
