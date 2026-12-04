/**
 * Halaman Pengingat LPT (admin kantor & superadmin).
 * Data lewat RPC Supabase (supabase-pengingat-lpt.sql); pesan WA masuk ke antrean wa_outbox yang dikirim bot Ayyubi.
 */
let pgData = [];
const pgEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pgTelp = n => { const s = String(n || '').replace(/\D/g, ''); return s ? s.slice(0, 4) + '••••' + s.slice(-3) : ''; };
const pgBoleh = () => localStorage.getItem('superadmin') === '1' || localStorage.getItem('admin') === '1';
const pgKantor = () => (window.getKantorAktif && window.getKantorAktif()) || localStorage.getItem('kantor') || '';

async function initPengingatPage() {
    const t = document.getElementById('page-title'); if (t) t.innerText = 'Pengingat LPT';
    if (!pgBoleh()) { document.getElementById('pg-root').innerHTML = '<div class="text-center mt-10" style="color:var(--label-secondary)">Halaman ini hanya untuk admin dan superadmin.</div>'; return; }
    if (localStorage.getItem('superadmin') === '1' || localStorage.getItem('superadminMode') === '1') { const c = document.getElementById('pg-balasan-card'); if (c) c.style.display = ''; }
    await pgMuatAtur();
    await pgMuat();
}

async function pgMuatAtur() {
    try {
        const { data } = await sb.from('pengingat_lpt_pengaturan').select('*').eq('kantor_id', pgKantor()).maybeSingle();
        if (data) { document.getElementById('pg-otomatis').checked = !!data.otomatis; document.getElementById('pg-batas').value = data.batas_hari; document.getElementById('pg-ulang').value = data.ulang_hari; }
    } catch (e) { }
}

async function pgSimpanAtur() {
    const { error } = await sb.rpc('pengingat_lpt_atur', { p_kantor: pgKantor(), p_otomatis: document.getElementById('pg-otomatis').checked, p_batas: +document.getElementById('pg-batas').value || 3, p_ulang: +document.getElementById('pg-ulang').value || 3 });
    if (error) { alert('Gagal menyimpan: ' + error.message); return; }
    if (window.showToast) showToast('Pengaturan disimpan'); await pgMuat();
}

async function pgMuat() {
    const box = document.getElementById('pg-daftar'); if (!box) return;
    box.innerHTML = 'Memuat…';
    const tahun = await getTahunAktif();
    const { data, error } = await sb.rpc('fn_pengingat_lpt_daftar', { p_kantor: pgKantor(), p_tahun: tahun, p_batas: +document.getElementById('pg-batas').value || 3 });
    if (error) { box.innerHTML = '<span style="color:#b91c1c">Gagal memuat: ' + pgEsc(error.message) + (/does not exist|Could not find/i.test(error.message) ? ' (jalankan supabase-pengingat-lpt.sql dulu)' : '') + '</span>'; return; }
    pgData = data || [];
    const adaNo = pgData.filter(r => r.no_wa).length;
    document.getElementById('pg-kpi').innerHTML =
        `<div class="pg-kpi"><b>${pgData.length}</b><span>Pegawai belum LPT</span></div>` +
        `<div class="pg-kpi"><b>${pgData.reduce((a, r) => a + r.jumlah, 0)}</b><span>Perjalanan belum LPT</span></div>` +
        `<div class="pg-kpi"><b>${adaNo}</b><span>Punya nomor WA</span></div>` +
        `<div class="pg-kpi"><b style="color:${pgData.length - adaNo ? '#b91c1c' : 'inherit'}">${pgData.length - adaNo}</b><span>Belum punya nomor</span></div>`;
    document.getElementById('pg-kirim-semua').disabled = !adaNo;
    if (!pgData.length) { box.innerHTML = '<div style="padding:12px;color:#166534">Tidak ada perjalanan dinas yang terlambat LPT. 🎉</div>'; return; }
    box.innerHTML = `<table class="pg-tbl"><thead><tr><th>Pegawai</th><th>Perjalanan belum LPT</th><th>Terlama</th><th>WhatsApp</th><th>Terakhir diingatkan</th><th></th></tr></thead><tbody>` + pgData.map((r, i) => {
        const st = r.no_wa ? (r.terverifikasi ? '<span class="pg-pill ok">terverifikasi</span>' : '<span class="pg-pill adm">diisi admin</span>') : '<span class="pg-pill no">belum ada</span>';
        const keg = (r.kegiatan || []).map(k => `<div>• ${k.st ? '<b>' + pgEsc(k.st) + '</b> · ' : ''}${pgEsc(k.tujuan || '-')} <span style="color:#6e6e73">(selesai ${pgEsc(String(k.selesai).split('-').reverse().join('-'))}, ${k.hari} hari)</span></div>`).join('');
        const aksi = r.no_wa ? `<button class="pg-btn" onclick="pgPopup('${pgEsc(r.nip)}')"><i class="fa-brands fa-whatsapp"></i> Kirim</button>` : `<button class="pg-btn" onclick="pgIsiNomor('${pgEsc(r.nip)}','${pgEsc(r.nama).replace(/'/g, '')}')">Isi nomor</button>`;
        return `<tr><td><b>${pgEsc(r.nama)}</b><div style="font-size:11.5px;color:#6e6e73">${pgEsc(r.nip)}</div></td><td>${keg}</td><td>${r.terlama_hari} hari</td><td>${st}<div style="font-size:11.5px;color:#6e6e73">${pgEsc(pgTelp(r.no_wa))}</div></td><td>${r.terakhir_diingatkan ? new Date(r.terakhir_diingatkan).toLocaleString('id-ID') : '-'}</td><td>${aksi}</td></tr>`;
    }).join('') + '</tbody></table>';
}

function pgPopup(nip) {
    const r = pgData.find(x => x.nip === nip); if (!r) return;
    const st = [...new Set((r.kegiatan || []).map(k => k.st).filter(Boolean))];
    if (!st.length) { alert('Nomor ST tidak ditemukan pada kegiatan orang ini.'); return; }
    window.waPengingatBuka({ st, nip });
}
async function pgBalasan() {
    if (localStorage.getItem('superadmin') !== '1' && localStorage.getItem('superadminMode') !== '1') return;
    const { data, error } = await sb.rpc('pengingat_lpt_balasan', { p_limit: 200 });
    if (error) { alert('Gagal memuat: ' + error.message + (/does not exist|Could not find/i.test(error.message) ? '\n(jalankan supabase-pengingat-lpt.sql dulu)' : '')); return; }
    document.getElementById('pg-bal-pop')?.remove();
    const el = document.createElement('div'); el.id = 'pg-bal-pop';
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
    const baris = (data || []).map(r => `<div style="padding:10px 0;border-bottom:1px solid #eef0f3"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${pgEsc(r.nama || 'Tidak dikenal')}</b><span style="color:#6e6e73;font-size:11.5px">${pgEsc(new Date(r.waktu).toLocaleString('id-ID'))}</span></div><div style="color:#6e6e73;font-size:11.5px">${pgEsc(pgTelp(r.no_wa))}${r.nip ? ' · ' + pgEsc(r.nip) : ''}</div><div style="white-space:pre-wrap;margin-top:3px">${pgEsc(r.pesan)}</div></div>`).join('');
    el.innerHTML = `<div style="background:#fff;border-radius:18px;width:min(640px,100%);max-height:88vh;display:flex;flex-direction:column;font-size:13px"><div style="padding:14px 20px;border-bottom:1px solid #eef0f3;display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:16px"><span><i class="fa-solid fa-inbox"></i> Balasan ke nomor bot</span><div style="display:flex;gap:6px"><button class="pg-btn" id="pg-bal-muat">Muat ulang</button><button class="pg-btn" id="pg-bal-x">✕</button></div></div><div style="padding:4px 20px 14px;overflow:auto">${baris || '<div style="padding:18px;color:#6e6e73">Belum ada balasan tercatat. (Hanya pesan pribadi dari pegawai yang nomornya terdaftar yang dicatat.)</div>'}</div></div>`;
    document.body.appendChild(el);
    el.querySelector('#pg-bal-x').onclick = () => el.remove();
    el.querySelector('#pg-bal-muat').onclick = pgBalasan;
    el.addEventListener('click', e => { if (e.target === el) el.remove(); });
}
async function pgKirim(nips) {
    const target = nips ? pgData.filter(r => nips.includes(r.nip)) : pgData.filter(r => r.no_wa);
    if (!target.length) return;
    if (!confirm('Kirim pengingat LPT lewat WhatsApp ke ' + target.length + ' pegawai (' + target.slice(0, 3).map(r => r.nama).join(', ') + (target.length > 3 ? ', …' : '') + ')?')) return;
    const { data, error } = await sb.rpc('pengingat_lpt_kirim', { p_kantor: pgKantor(), p_tahun: await getTahunAktif(), p_nips: nips || target.map(r => r.nip) });
    if (error) { alert('Gagal: ' + error.message); return; }
    if (window.showToast) showToast(data.diantrekan + ' pesan masuk antrean WhatsApp' + (data.tanpa_nomor ? ' (' + data.tanpa_nomor + ' tanpa nomor)' : '')); else alert(data.diantrekan + ' pesan masuk antrean WhatsApp');
    await pgMuat();
}

async function pgIsiNomor(nip, nama) {
    const no = prompt('Nomor WhatsApp ' + nama + ' (contoh 081234567890):'); if (!no) return;
    const { error } = await sb.rpc('pengingat_lpt_isi_nomor', { p_kantor: pgKantor(), p_nip: nip, p_no_wa: no });
    if (error) { alert('Gagal: ' + error.message); return; }
    if (window.showToast) showToast('Nomor tersimpan (diisi admin)'); await pgMuat(); if (document.getElementById('pg-cakupan').innerHTML) pgCakupan();
}

async function pgCakupan() {
    const box = document.getElementById('pg-cakupan'); box.innerHTML = 'Memuat…';
    const { data, error } = await sb.rpc('pengingat_lpt_cakupan', { p_kantor: pgKantor() });
    if (error) { box.innerHTML = '<span style="color:#b91c1c">' + pgEsc(error.message) + '</span>'; return; }
    const ok = data.filter(r => r.no_wa).length;
    box.innerHTML = `<div class="text-sm mb-2"><b>${ok}</b> dari <b>${data.length}</b> pegawai punya nomor (${data.filter(r => r.terverifikasi).length} terverifikasi sendiri).</div><div style="overflow-x:auto"><table class="pg-tbl" style="min-width:560px"><thead><tr><th>Pegawai</th><th>Status</th><th></th></tr></thead><tbody>` + data.map(r => {
        const st = r.no_wa ? (r.terverifikasi ? '<span class="pg-pill ok">terverifikasi</span>' : '<span class="pg-pill adm">diisi admin</span>') + ' ' + pgEsc(pgTelp(r.no_wa)) : '<span class="pg-pill no">belum ada</span>';
        const aksi = r.terverifikasi ? '' : `<button class="pg-btn" onclick="pgIsiNomor('${pgEsc(r.nip)}','${pgEsc(r.nama).replace(/'/g, '')}')">${r.no_wa ? 'Ubah' : 'Isi'} nomor</button>`;
        return `<tr><td>${pgEsc(r.nama)}<div style="font-size:11.5px;color:#6e6e73">${pgEsc(r.nip)}</div></td><td>${st}</td><td>${aksi}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

window.initPengingatPage = initPengingatPage;
window.pgMuat = pgMuat; window.pgKirim = pgKirim; window.pgBalasan = pgBalasan; window.pgPopup = pgPopup; window.pgSimpanAtur = pgSimpanAtur; window.pgIsiNomor = pgIsiNomor; window.pgCakupan = pgCakupan;
