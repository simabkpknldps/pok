/**
 * js/pages/lapkeu.js
 * Halaman "Laporan Keuangan": baca Excel MyIntress (SheetJS) -> LKCore -> Word (docx).
 * Logika angka dan dokumen ada di js/lapkeu-core.js (bisa diuji di Node).
 */
(function () {
    const el = id => document.getElementById(id);
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const LK = { ini: {}, lalu: {}, meta: {}, manual: {}, idn: {} };

    function isAdmin() { return localStorage.getItem('admin') === '1'; }
    function kunciSimpan() { return 'lapkeu:' + (window.getKantorAktif ? getKantorAktif() : '-'); }
    function muatSimpan() { try { return JSON.parse(localStorage.getItem(kunciSimpan()) || '{}'); } catch (e) { return {}; } }
    function simpan() {
        try {
            localStorage.setItem(kunciSimpan(), JSON.stringify({
                idn: ambilIdentitas(), manual: LK.manual
            }));
        } catch (e) { /* abaikan */ }
    }

    function muatSkrip(src) {
        return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('gagal ' + src)); document.head.appendChild(s); });
    }
    async function muatXlsx() {
        if (window.XLSX) return;
        for (const src of ['https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js']) {
            try { await muatSkrip(src); if (window.XLSX) return; } catch (e) { /* berikutnya */ }
        }
        throw new Error('Gagal memuat pustaka pembaca Excel (periksa koneksi internet).');
    }
    async function muatDocx() {
        if (window.docx) return window.docx;
        for (const src of ['https://cdn.jsdelivr.net/npm/docx@9.5.0/dist/index.iife.js', 'https://unpkg.com/docx@9.5.0/dist/index.iife.js']) {
            try { await muatSkrip(src); if (window.docx) return window.docx; } catch (e) { /* berikutnya */ }
        }
        throw new Error('Gagal memuat pustaka pembuat Word (periksa koneksi internet).');
    }

    // Berkas MyIntress memuat sel teks "Infinity"; SheetJS membacanya sebagai teks sehingga aman, tapi nilainya diabaikan.
    async function bacaBerkas(files, hasil, meta) {
        await muatXlsx();
        for (const f of files) {
            try {
                const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
                const nama = wb.SheetNames[0];
                const jenis = LKCore.klasifikasi(nama) || wb.SheetNames.map(LKCore.klasifikasi).find(Boolean);
                if (!jenis) { meta.salah.push(f.name); continue; }
                const sheet = wb.Sheets[LKCore.klasifikasi(nama) ? nama : wb.SheetNames.find(n => LKCore.klasifikasi(n))];
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
                hasil[jenis] = LKCore.parse(jenis, rows);
                meta.tahun = meta.tahun || LKCore.tahunDariRows(rows);
                Object.assign(meta.idn, LKCore.identitasDariRows(rows));
                meta.nama[jenis] = f.name;
            } catch (e) { meta.salah.push(f.name + ' (' + e.message + ')'); }
        }
    }

    function ceklis(elId, set, meta) {
        el(elId).innerHTML = LKCore.URUTAN.map(k => {
            const ada = !!set[k];
            return `<div>${ada ? '<span style="color:#34c759">✔</span>' : '<span style="color:var(--label-secondary)">○</span>'} ${esc(LKCore.JENIS[k].nama)}${ada ? ' <span class="text-xs" style="color:var(--label-secondary)">' + esc(meta.nama[k] || '') + '</span>' : ''}</div>`;
        }).join('') + (meta.salah.length ? `<div class="mt-1" style="color:#ff3b30">Tidak dikenali: ${meta.salah.map(esc).join(', ')}</div>` : '');
    }

    async function pilihIni(files) {
        const m = { nama: {}, salah: [], idn: {}, tahun: null };
        LK.ini = {}; await bacaBerkas([...files], LK.ini, m); LK.meta = m;
        ceklis('lk-ceklis', LK.ini, m); setelahBaca();
    }
    async function pilihLalu(files) {
        const m = { nama: {}, salah: [], idn: {}, tahun: null };
        LK.lalu = {}; await bacaBerkas([...files], LK.lalu, m);
        ceklis('lk-ceklis-lalu', LK.lalu, m);
        if (m.tahun && LK.meta.tahun && m.tahun !== LK.meta.tahun - 1) el('lk-status').innerHTML = `<span style="color:#ff9500">Set tahun lalu terbaca tahun ${m.tahun}; seharusnya ${LK.meta.tahun - 1}.</span>`;
    }

    function ambilIdentitas() {
        const v = id => (el(id) ? el(id).value : '');
        return { kantor: v('lk-kantor'), tahun: v('lk-tahun'), status: v('lk-status-lap'), kota: v('lk-kota'), tglTtd: v('lk-tgl'), kepala: v('lk-kepala'), nip: v('lk-nip'), alamat1: v('lk-al1'), alamat2: v('lk-al2'), alamat3: v('lk-al3'), profil: v('lk-profil') };
    }
    function isiIdentitas(i) {
        const s = (id, x) => { if (el(id) && x != null && x !== '') el(id).value = x; };
        s('lk-kantor', i.kantor); s('lk-tahun', i.tahun); s('lk-status-lap', i.status); s('lk-kota', i.kota); s('lk-tgl', i.tglTtd);
        s('lk-kepala', i.kepala); s('lk-nip', i.nip); s('lk-al1', i.alamat1); s('lk-al2', i.alamat2); s('lk-al3', i.alamat3); s('lk-profil', i.profil);
    }

    function setelahBaca() {
        const ada = Object.keys(LK.ini).length;
        if (!ada) { el('lk-lanjut').classList.add('hidden'); el('lk-status').textContent = 'Belum ada berkas yang dikenali.'; return; }
        el('lk-status').textContent = '';
        const simp = muatSimpan();
        const idn = Object.assign({}, simp.idn || {});
        const dariBerkas = LK.meta.idn || {};
        if (!idn.kantor) idn.kantor = (dariBerkas.satker || '').replace(/\b([A-Z])([A-Z]+)\b/g, (m, a, b) => a + b.toLowerCase()).replace(/\bDan\b/, 'dan');
        if (!idn.tahun && LK.meta.tahun) idn.tahun = LK.meta.tahun;
        if (!idn.kepala && dariBerkas.kpa) idn.kepala = dariBerkas.kpa.split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ');
        if (!idn.nip && dariBerkas.nip) idn.nip = dariBerkas.nip;
        if (!idn.kota) idn.kota = 'Denpasar';
        if (!idn.status) idn.status = LK.meta.tahun && LK.meta.tahun >= new Date().getFullYear() ? 'Interim' : 'Unaudited';
        isiIdentitas(idn);
        LK.manual = simp.manual || {};
        tampilRingkas(); tampilPenjelasan();
        el('lk-lanjut').classList.remove('hidden');
    }

    function tampilRingkas() {
        const S = LKCore.ringkas(LK.ini), rp = LKCore.rp;
        const k = (j, a, b) => `<div class="ios-panel p-3" style="background:var(--fill,transparent)"><div class="text-xs" style="color:var(--label-secondary)">${esc(j)}</div><div class="text-[15px] font-semibold">${esc(a)}</div>${b ? `<div class="text-xs" style="color:var(--label-secondary)">${esc(b)}</div>` : ''}</div>`;
        el('lk-ringkas').innerHTML = [
            k('Realisasi Pendapatan', rp(S.pendReal), S.pendAng ? (S.pendReal / S.pendAng * 100).toFixed(2) + '% dari estimasi' : ''),
            k('Realisasi Belanja', rp(S.belReal), S.belAng ? (S.belReal / S.belAng * 100).toFixed(2) + '% dari pagu' : ''),
            k('Surplus/Defisit LO', rp(S.surplus[0])),
            k('Jumlah Aset', rp(S.aset[0])), k('Jumlah Kewajiban', rp(S.kewajiban[0])), k('Jumlah Ekuitas', rp(S.ekuitas[0]))
        ].join('');
        const m = LKCore.periksa(LK.ini);
        const kurang = LKCore.URUTAN.filter(x => !LK.ini[x]).map(x => LKCore.JENIS[x].nama);
        el('lk-periksa').innerHTML =
            (m.length ? m.map(x => `<div style="color:#ff3b30">⚠ ${esc(x)}</div>`).join('') : '<div style="color:#34c759">✔ Pemeriksaan silang lolos: Neraca seimbang, LPE cocok dengan Neraca, jumlah per akun cocok dengan LRA.</div>')
            + (kurang.length ? `<div class="mt-1" style="color:#ff9500">Belum diunggah: ${kurang.map(esc).join(', ')}. Bagian terkait di Word akan kosong.</div>` : '');
    }

    function tampilPenjelasan() {
        const daftar = LKCore.daftarPenjelasan(LK.ini).filter(d => d.ada);
        el('lk-penjelasan').innerHTML = daftar.map(d => `
            <div class="mb-3">
              <label class="text-sm font-semibold">${esc(d.id)} ${esc(d.nama)}</label>
              <textarea data-lk-id="${esc(d.id)}" rows="${d.bebas ? 2 : 3}" class="ios-field" placeholder="${d.bebas ? 'Bila tidak ada, biarkan kosong' : 'Penyebab kenaikan/penurunan, kondisi khusus, tindak lanjut...'}">${esc(LK.manual[d.id] || '')}</textarea>
            </div>`).join('');
        el('lk-penjelasan').querySelectorAll('textarea').forEach(t => t.oninput = () => { LK.manual[t.dataset.lkId] = t.value; simpan(); });
    }

    async function panggilJarwo(body) {
        await waitSupabaseAuthReady();
        const { data } = await sb.auth.getSession();
        const jwt = data && data.session && data.session.access_token;
        if (!jwt) throw new Error('Sesi login habis, silakan login ulang.');
        const r = await fetch(SUPABASE_URL + '/functions/v1/jarwo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt, apikey: SUPABASE_KEY },
            body: JSON.stringify({ ...body, kantor: getKantorAktif(), tahun: await getTahunAktif() }),
            signal: AbortSignal.timeout(130000)
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
        return j;
    }

    // Jarwo menyusun penjelasan dari angka; yang sudah Anda isi tidak ditimpa kecuali dicentang
    async function minta() {
        const b = el('lk-btnJarwo'), st = el('lk-jarwo-status');
        const timpa = el('lk-jarwo-timpa').checked;
        const awal = b.innerHTML; b.disabled = true;
        try {
            const idn = ambilIdentitas();
            let pos = LKCore.bahanPenjelasan(LK.ini, LK.lalu).filter(p => timpa || !(LK.manual[p.id] || '').trim());
            if (!pos.length) { st.textContent = 'Semua pos sudah terisi.'; return; }
            let selesai = 0, gagal = 0, galat = '';
            for (let i = 0; i < pos.length; i += 10) {
                const bagian = pos.slice(i, i + 10);
                b.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Jarwo menulis ' + Math.min(i + 10, pos.length) + '/' + pos.length + '...';
                try {
                    const j = await panggilJarwo({ mode: 'lk_penjelasan', kantor_nama: idn.kantor, tahun_lk: idn.tahun, pos: bagian });
                    const hasil = (j.penjelasan || (j.draft && j.draft.penjelasan) || {});
                    bagian.forEach(p => { const t = hasil[p.id]; if (t && String(t).trim()) { LK.manual[p.id] = String(t).trim(); selesai++; } else gagal++; });
                } catch (e) { gagal += bagian.length; galat = e.message || String(e); }
                simpan(); tampilPenjelasan();
            }
            st.innerHTML = `<span style="color:${gagal ? '#ff9500' : '#34c759'}">${selesai} pos ditulis Jarwo${gagal ? ', ' + gagal + ' gagal (ulangi lagi untuk yang kosong)' : ''}. Mohon dikoreksi; teks "[Isi penyebab: ...]" perlu Anda lengkapi.</span>`
                + (galat ? `<div style="color:#ff3b30" class="mt-1">Galat dari Jarwo: ${esc(galat)}${/pesan kosong/i.test(galat) ? ' (fungsi Jarwo di Supabase belum diperbarui; deploy ulang fungsi jarwo)' : ''}</div>` : '');
        } finally { b.disabled = false; b.innerHTML = awal; }
    }

    async function buat() {
        const b = el('lk-btnBuat'), info = el('lk-aksi-info');
        const awal = b.innerHTML; b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Menyusun...';
        try {
            const docx = await muatDocx();
            simpan();
            const o = Object.assign(ambilIdentitas(), { manual: LK.manual });
            if (!o.tahun) throw new Error('Isi tahun anggaran.');
            const dok = LKCore.buatDokumen(docx, LK.ini, LK.lalu, o);
            const blob = await docx.Packer.toBlob(dok);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = 'Laporan Keuangan ' + o.tahun + ' ' + (o.kantor || '').replace(/[\\/:*?"<>|]/g, '-') + '.docx';
            document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            info.innerHTML = '<span style="color:#34c759">Dokumen terunduh.</span> Buka di Word, lalu klik kanan Daftar Isi dan pilih Perbarui Bidang agar nomor halaman terisi. Isian bertanda kuning belum diisi.';
        } catch (e) {
            info.innerHTML = '<span style="color:#ff3b30">Gagal: ' + esc(e.message) + '</span>';
        } finally { b.disabled = false; b.innerHTML = awal; }
    }

    async function initLapkeuPage() {
        const title = el('page-title'); if (title) title.innerText = 'Laporan Keuangan';
        if (!isAdmin()) { el('lk-root').innerHTML = '<div class="text-center text-red-500 mt-10">Halaman ini khusus admin.</div>'; return; }
        el('lk-file').onchange = e => pilihIni(e.target.files).catch(x => { el('lk-status').innerHTML = '<span style="color:#ff3b30">' + esc(x.message) + '</span>'; });
        el('lk-file-lalu').onchange = e => pilihLalu(e.target.files).catch(x => { el('lk-status').innerHTML = '<span style="color:#ff3b30">' + esc(x.message) + '</span>'; });
        el('lk-btnBuat').onclick = buat;
        el('lk-btnJarwo').onclick = minta;
        ['lk-kantor', 'lk-tahun', 'lk-status-lap', 'lk-kota', 'lk-tgl', 'lk-kepala', 'lk-nip', 'lk-al1', 'lk-al2', 'lk-al3', 'lk-profil'].forEach(id => { if (el(id)) el(id).onchange = simpan; });
        ceklis('lk-ceklis', {}, { nama: {}, salah: [] }); ceklis('lk-ceklis-lalu', {}, { nama: {}, salah: [] });
    }
    window.initLapkeuPage = initLapkeuPage;

    (function () {
        const tampil = () => { const b = document.getElementById('nav-lapkeu'); if (b && isAdmin()) b.classList.remove('hidden'); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tampil); else tampil();
    })();
})();
