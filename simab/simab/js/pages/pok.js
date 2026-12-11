/**
 * Halaman POK
 */


window.rawPokData = [];
window.expandedCodes = new Set();
window.expandedSeksi = new Set(); // Seksi (grup) yang sedang dibuka
window.searchResults = [];
window.searchIndex = -1;
window.selectedKode = "";
window.detilKegiatanData = [];
window.refCoaData = null; // cache B1 & B2 sheet ref_coa (kodeSatker, kodeUnit)

// Warna badge per Seksi (kolom I sheet pok_sumber_2026) — tint lembut khas iOS
const POK_SEKSI_COLORS = {
    'PN': 'background: rgba(0,113,227,0.1); color: #0071E3;',
    'HI': 'background: rgba(175,82,222,0.12); color: #AF52DE;',
    'KI': 'background: rgba(255,159,10,0.14); color: #C77400;',
    'Lelang': 'background: rgba(255,59,48,0.1); color: #FF3B30;',
    'Penilaian': 'background: rgba(52,199,89,0.12); color: #248A3D;',
    'PKN': 'background: rgba(88,86,214,0.12); color: #5856D6;',
    'Umum': 'background: rgba(118,118,128,0.14); color: #3C3C43;'
};

function pokSeksiBadgeClass(seksi) {
    return POK_SEKSI_COLORS[seksi] || 'background: rgba(118,118,128,0.1); color: #3C3C43;';
}

// Mode "Tampilan Utuh": seluruh POK jadi satu pohon, tanpa dikelompokkan per Seksi.
// Dalam mode ini semua baris memakai kunci Seksi semu 'Semua'.
const POK_UTUH_KEY = 'Semua';
function pokSeksiKey(item) {
    return window.pokUtuh ? POK_UTUH_KEY : ((item && item.bidang) || 'Lainnya');
}
// Urutan program: CD selalu paling atas, WA sesudahnya, lainnya (A-Z) di bawahnya.
function pokProgRank(item) {
    const p = String((item && item.prog) || '').trim().toUpperCase();
    return p === 'CD' ? 0 : (p === 'WA' ? 1 : 2);
}
function pokUrutProgram(a, b) {
    const ra = pokProgRank(a), rb = pokProgRank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 2) {
        const c = String(a.prog || '').localeCompare(String(b.prog || ''));
        if (c) return c;
    }
    return 0;
}
function pokKodeUrut(a, b) {
    return pokUrutProgram(a, b) || String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true });
}
function pokAnchorKodeUtuh() {
    const items = pokGroupItemsForSeksi(POK_UTUH_KEY);
    return items.filter(it => {
        const c = String(it.kode);
        return !items.some(o => String(o.kode) !== c && c.startsWith(String(o.kode) + '.'));
    }).map(it => String(it.kode));
}
function togglePokUtuh() {
    window.pokUtuh = !window.pokUtuh;
    window.expandedCodes.clear();
    window.expandedSeksi.clear();
    window.searchResults = [];
    const cari = document.getElementById('searchPok');
    if (cari) cari.value = '';
    const btn = document.getElementById('toggleUtuhBtn');
    if (window.pokUtuh) {
        pokAnchorKodeUtuh().forEach(c => window.expandedCodes.add(POK_UTUH_KEY + '::' + c));
        window.expandedSeksi.add(POK_UTUH_KEY);
    }
    if (btn) {
        btn.innerHTML = window.pokUtuh
            ? '<i class="fa-solid fa-layer-group text-xs"></i> Per Seksi'
            : '<i class="fa-solid fa-table-list text-xs"></i> POK Utuh';
        btn.style.background = window.pokUtuh ? 'var(--ios-blue)' : '';
        btn.style.color = window.pokUtuh ? '#fff' : '';
    }
    const eb = document.getElementById('toggleExpandBtn');
    if (eb) eb.innerHTML = window.pokUtuh ? '<i class="fa-solid fa-compress"></i> Collapse All' : '<i class="fa-solid fa-expand"></i> Expand All';
    renderPok();
}

function toggleSeksiGroup(seksi) {
    if (window.expandedSeksi.has(seksi)) {
        window.expandedSeksi.delete(seksi);
    } else {
        window.expandedSeksi.add(seksi);
    }
    renderPok();
}

async function initPokPage() {
    window.expandedCodes = new Set();
    window.expandedSeksi = new Set();
    window.searchResults = [];
    window.selectedKode = "";
    window.pokSdFilter = 'ALL';
    window.pokUtuh = false;
    { const b = document.getElementById('tambahRoBtn'); if (b) b.style.display = pokBolehTambahBaris() ? '' : 'none'; }
    const wd = document.getElementById('pok-sd-toggle');
    if (wd) commonRenderSumberToggle(wd, 'ALL', v => { window.pokSdFilter = v; renderPok(); });
    pokInjectHapusDataBtn();
    pokInjectRefreshBtn();
    await loadPokData();
}

// Tombol "Refresh": muat ulang data POK/kegiatan/blokir terbaru dari database
// tanpa memuat ulang halaman; baris yang sedang dibuka tetap terbuka.
function pokInjectRefreshBtn() {
    document.getElementById('pok-btnRefresh')?.remove();
    const expandBtn = document.getElementById('toggleExpandBtn');
    if (!expandBtn) return;
    const btn = document.createElement('button');
    btn.id = 'pok-btnRefresh';
    btn.className = expandBtn.className; btn.style.height = '40px';
    btn.style.marginRight = '8px';
    btn.title = 'Muat ulang data POK terbaru';
    btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Refresh';
    btn.onclick = async () => {
        if (btn.disabled) return;
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-rotate fa-spin"></i> Memuat…';
        try { await loadPokData(); } finally {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Refresh';
        }
    };
    const pertama = document.getElementById('pok-btnHapusData') || expandBtn;
    pertama.parentNode.insertBefore(btn, pertama);
}

// Tombol "Hapus Data POK" -- HANYA utk admin kantor sendiri & superadmin
// (mode SuperAdmin). Disisipkan lewat JS (bukan di pok.html) tepat di
// sebelah kiri tombol Expand All, supaya tidak perlu ubah file HTML.
function pokInjectHapusDataBtn() {
    document.getElementById('pok-btnHapusData')?.remove(); // jaga2 kalau initPokPage dipanggil ulang

    const isAdmin = localStorage.getItem('admin') === '1';
    const isSuperadminMode = localStorage.getItem('superadminMode') === '1';
    if (!isAdmin && !isSuperadminMode) return; // user biasa/aksesMenu tidak lihat tombol ini sama sekali

    const expandBtn = document.getElementById('toggleExpandBtn');
    if (!expandBtn) return;

    const btn = document.createElement('button');
    btn.id = 'pok-btnHapusData';
    btn.className = expandBtn.className; btn.style.height = '40px'; // ikut style tombol Expand All biar konsisten, warna dibedain lewat inline style
    btn.style.background = 'var(--ios-red)';
    btn.style.color = '#fff';
    btn.style.marginRight = '8px';
    btn.innerHTML = '<i class="fa-solid fa-trash"></i> Hapus Data POK';
    btn.onclick = pokKonfirmasiHapusData;

    expandBtn.parentNode.insertBefore(btn, expandBtn);
}

// Hapus SEMUA data POK utk kantor+tahun aktif sekarang. Perlu 2 tahap
// konfirmasi (peringatan jelas + ketik ulang kode kantor) karena ini
// aksi destruktif & tidak bisa dibatalkan.
function pokKonfirmasiHapusData() {
    const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
    getTahunAktif().then(tahunAktif => {
        const { overlay, popup } = commonOpenOverlay(`
            <div class="flex items-center gap-3 mb-1">
                <div class="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style="background: rgba(255,59,48,0.1); color: #FF3B30;">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                </div>
                <h3 class="text-lg font-semibold text-slate-800">Hapus SEMUA Data POK</h3>
            </div>
            <p class="text-sm text-slate-600">
                Ini akan menghapus <strong>SELURUH data POK</strong> untuk kantor
                <strong>${kantorAktif || '-'}</strong>, tahun anggaran
                <strong>${tahunAktif}</strong> -- semua Seksi, semua baris.
                Aksi ini <strong>TIDAK BISA DIBATALKAN</strong>.
            </p>
            <p class="text-sm text-slate-600 mt-1">
                Ketik <strong>"${kantorAktif}"</strong> di bawah ini untuk konfirmasi:
            </p>
            <input id="pok-hapus-konfirmasiInput" type="text" placeholder="Ketik kode kantor di sini"
                class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm mt-1 focus:outline-none focus:ring-2 focus:ring-red-500">
            <div class="flex justify-end gap-2 mt-3">
                <button id="pok-hapus-cancelBtn" class="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-sm font-medium">Batal</button>
                <button id="pok-hapus-confirmBtn" class="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium">
                    <i class="fa-solid fa-trash mr-1"></i> Hapus Semua
                </button>
            </div>
        `, 'max-w-md');

        popup.querySelector('#pok-hapus-cancelBtn').onclick = () => overlay.remove();
        popup.querySelector('#pok-hapus-confirmBtn').onclick = async () => {
            const inputEl = popup.querySelector('#pok-hapus-konfirmasiInput');
            if (inputEl.value.trim() !== String(kantorAktif)) {
                alert('Kode kantor yang diketik tidak cocok. Hapus dibatalkan.');
                return;
            }

            const btn = popup.querySelector('#pok-hapus-confirmBtn');
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menghapus...';

            try {
                await waitSupabaseAuthReady();
                const { error } = await sb.from('pok')
                    .delete()
                    .eq('kantor_id', kantorAktif)
                    .eq('tahun', tahunAktif);
                if (error) throw new Error(error.message);

                overlay.remove();
                showToast(`Semua data POK kantor ${kantorAktif} tahun ${tahunAktif} berhasil dihapus`);
                window.rawPokData = [];
                window.expandedCodes = new Set();
                window.expandedSeksi = new Set();
                renderPok();
            } catch (e) {
                alert('Gagal menghapus: ' + (e.message || 'Tidak diketahui'));
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-trash mr-1"></i> Hapus Semua';
            }
        };
    });
}

// Firebase Auth butuh waktu (async) buat "menghidupkan ulang" sesi login yang
// tersimpan tiap kali halaman dibuka/di-refresh. Kalau query Firestore langsung
// ditembak sebelum ini selesai, request.auth masih kosong -> ditolak Rules
// ("insufficient permissions") walau sebenarnya user sudah login. Fungsi ini
// nunggu sampai Firebase Auth benar2 siap (auth state ready) dulu.

async function loadPokData() {
    const tbody = document.getElementById('pok-tbody');
    try {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center p-6" style="color: var(--label-secondary);"><i class="fa-solid fa-spinner fa-spin mr-2" style="color: var(--ios-blue);"></i>Memuat data...</td></tr>`;

        // Pastikan Supabase Auth sudah selesai memuat ulang sesi login sebelum
        // query ke database (lihat komentar waitSupabaseAuthReady di supabase-config.js).
        await waitSupabaseAuthReady();

        const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktif = await getTahunAktif();
        const isSuperadminView = false; // data SELALU mengikuti satker terpilih (superadmin di Kanwil tidak melihat data KPKNL)
        // Superadmin (mode SuperAdmin): lihat POK/Blokir gabungan semua kantor.
        // User biasa/admin: dikunci kantor+tahun aktif sesi ini.
        const scopeFilters = isSuperadminView ? { tahun: tahunAktif } : { kantor_id: kantorAktif, tahun: tahunAktif };

        // Ambil pok, kegiatan, & blokir BARENGAN — kegiatan dipakai utk hitung
        // Realisasi LIVE, blokir dipakai utk hitung Blokir LIVE. Kegiatan tetap
        // di-fetch RAW (semua kantor/tahun) & disimpan ke cache global
        // (window.kegiatanRowsCache) TANPA filter -- cache ini dipakai bareng
        // halaman lain (Perjadinku/Perbantuan) yang butuh pandangan lintas-kantor
        // (by nama pegawai). Baru difilter LOKAL di sini sesuai konteks POK.
        const [pokRows, kegiatanRowsRaw, blokirRows] = await Promise.all([
            sbFetchAll('pok', '*', scopeFilters),
            sbFetchAll('kegiatan'),
            sbFetchAll('blokir', '*', scopeFilters)
        ]);

        window.kegiatanRowsCache = kegiatanRowsRaw || [];

        // Subset kegiatan sesuai konteks POK (kantor+tahun aktif, kecuali
        // superadmin yang lihat gabungan semua kantor) -- dipakai HANYA utk
        // hitung Realisasi di bawah, tidak menimpa cache global di atas.
        const kegiatanRows = window.kegiatanRowsCache.filter(d =>
            Number(d.tahun) === tahunAktif && (isSuperadminView || d.kantor_id === kantorAktif)
        );

        // Realisasi = jumlah semua kegiatan yang MAK-nya sama dengan Kode POK ini.
        const realisasiByMak = {};
        kegiatanRows.forEach(d => {
            const mak = String(d.mak || '').trim();
            if (!mak) return;
            realisasiByMak[mak] = (realisasiByMak[mak] || 0) + (Number(d.jumlah) || 0);
        });

        // Blokir = kolom 'nilai' dari baris blokir dengan id yang sama dgn Kode.
        window.blokirRowsCache = (blokirRows || []).map(d => ({ id: d.id, nilai: Number(d.nilai) || 0 }));
        const blokirByKode = {};
        window.blokirRowsCache.forEach(d => { blokirByKode[d.id] = d.nilai; });

        // Nama kolom di Supabase pakai snake_case & beda dikit dari yang dipakai di
        // seluruh file ini (sd->sumber, seksi->bidang, es_i->es1), jadi dipetakan
        // ulang di sini SAJA supaya sisa kode di bawah (render, export, dll) tidak
        // perlu diubah apapun. 'kode' field eksplisit (BUKAN id baris lagi -- id
        // baris sekarang komposit Kode+Seksi). 'docId' = id baris Supabase, dipakai
        // fitur Ubah POK.
        const data = (pokRows || []).map(d => {
            const kode = d.kode || d.id; // fallback ke id kalau data lama blm ada kolom kode
            const pagu = d.pagu || 0;
            const blokir = blokirByKode[kode] || 0; // LIVE, dikunci per Kode
            const realisasi = realisasiByMak[kode] || 0; // LIVE, dikunci per Kode
            const sisa = pagu - blokir - realisasi;
            return {
                docId: d.id,
                kode,
                uraian: d.uraian || '',
                pagu, blokir, realisasi, sisa,
                sumber: d.sd || '',
                bidang: d.seksi || '',
                ba: d.ba || '',
                es1: d.es_i || '',
                prog: d.prog || '',
                satker: d.satker || '',
                kppn: d.kppn || '',
                kantorId: d.kantor_id || kantorAktif,
                tahun: d.tahun || tahunAktif
            };
        });

        if (!data || !Array.isArray(data)) {
            throw new Error('Format data tidak valid');
        }

        // Postgres TIDAK menjamin urutan baris tetap sama antar-query (beda dari
        // Sheet yang selalu urut dari atas ke bawah) — jadi diurutkan eksplisit di
        // sini berdasarkan Kode, supaya tampilan tabel selalu konsisten & rapi
        // walau ada baris yang baru saja diedit.
        data.sort((a, b) => pokUrutProgram(a, b) || String(a.kode).localeCompare(String(b.kode)));

        window.rawPokData = data;
        renderPok();
    } catch (e) {
        console.error('Error loading POK data:', e);
        const errorMsg = e.name === 'AbortError'
            ? 'Timeout: Server tidak merespons (>30 detik)'
            : e.message || 'Gagal memuat data';
        tbody.innerHTML = `<tr><td colspan="8" class="text-red-500 p-4 text-center">❌ ${errorMsg}</td></tr>`;
    }
}

// ========================================
// REF COA (kode satker & kode unit statis dari sheet ref_coa, B1 & B2)
// ========================================

async function fetchRefCoaData() {
    if (window.refCoaData) return window.refCoaData;
    try {
        // Kode Satker/Unit itu cuma 2 nilai statis yang jarang berubah — disimpan
        // di 1 baris kecil tabel config (id='refCoa', kolom data jsonb berisi
        // {kodeSatker, kodeUnit}). CATATAN: sekarang buildKodeSalin() default
        // pakai field satker/kppn dari baris POK-nya sendiri (lebih akurat), jadi
        // fungsi ini praktis cuma fallback & jarang dipanggil.
        await waitSupabaseAuthReady();
        const { data, error } = await sb.from('config').select('data').eq('id', 'refCoa').single();
        if (!error && data) {
            window.refCoaData = data.data;
        } else {
            console.error('Baris config/refCoa belum ada di Supabase.', error);
        }
    } catch (e) {
        console.error('Gagal memuat data ref_coa:', e);
    }
    return window.refCoaData;
}

// Susun string kode salin sesuai format:
// {kodeSatker}.{kodeUnit}.{kodeAkun}.{BA}{Es1}{Prog}.{gabungan4digit+seksi}.{prefix}000000001.00000.2.2251.2.000000.000000
// Nilai fallback KALAU baris POK belum punya field satker/kppn (mis. data lama
// yang belum sempat di-migrasi ulang dari sheet yang sudah ada kolom Satker/KPPN).
const POK_KODE_SATKER_FALLBACK = '538065';
const POK_KODE_KPPN_FALLBACK = '037';

function buildKodeSalin(item) {
    const c = String(item.kode || '');
    const parts = c.split('.');
    // Kode akun = segmen kedua dari belakang, contoh: 4798.FAE.007.100.A.524111.01 -> 524111
    const kodeAkun = parts.length >= 2 ? parts[parts.length - 2] : '';
    // Gabungan 2 segmen pertama, contoh: 4798.FAE... -> 4798FAE
    const gabungan = parts.length >= 2 ? (parts[0] + parts[1]) : '';

    const pad = (val, len) => {
        const s = String(val ?? '').trim();
        return (/^\d+$/.test(s) && s.length < len) ? s.padStart(len, '0') : s;
    };
    const ba = pad(item.ba, 3);   // ikut data baris (kolom I)
    const es1 = pad(item.es1, 2); // ikut data baris (kolom J)
    const prog = String(item.prog || '').trim(); // ikut data baris (kolom K)
    const kodeSatker = String(item.satker || '').trim() || POK_KODE_SATKER_FALLBACK; // kolom L
    const kodeKppn = String(item.kppn || '').trim() || POK_KODE_KPPN_FALLBACK;       // kolom M

    // RM -> A, PNBP -> D
    const prefix = String(item.sumber || '').toUpperCase() === 'PNBP' ? 'D' : 'A';

    return [
        kodeSatker,
        kodeKppn,
        kodeAkun,
        ba + es1 + prog,
        gabungan,
        prefix + '000000001',
        '00000',
        '2',
        '2251',
        '2',
        '000000',
        '000000'
    ].join('.');
}

// Tombol salin: tampilkan pilihan -- COA SAKTI (perilaku lama, tidak berubah) atau MAK SiMAB.
function copyKodeAkun(idx) {
    const item = window.rawPokData[idx];
    if (!item) return;

    const kodeSakti = buildKodeSalin(item);
    const makSimab = String(item.kode || '');
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const { overlay, popup } = pokOpenOverlay(`
        <h3 class="text-[16px] font-semibold" style="color: var(--label);"><i class="fa-solid fa-copy mr-2"></i>Salin Kode</h3>
        <div class="text-xs" style="color: var(--label-secondary);">${esc(item.uraian || '')}</div>
        <button type="button" id="pokSalinSakti" class="text-left rounded-xl p-3 transition" style="border: 1px solid var(--divider); background: var(--sidebar-bg);">
            <div class="text-sm font-semibold" style="color: var(--label);">COA SAKTI</div>
            <div class="font-mono text-[11px] break-all mt-0.5" style="color: var(--label-secondary);">${esc(kodeSakti)}</div>
        </button>
        <button type="button" id="pokSalinMak" class="text-left rounded-xl p-3 transition" style="border: 1px solid var(--divider); background: var(--sidebar-bg);">
            <div class="text-sm font-semibold" style="color: var(--label);">MAK SiMAB</div>
            <div class="font-mono text-[11px] break-all mt-0.5" style="color: var(--label-secondary);">${esc(makSimab)}</div>
        </button>
        <button type="button" id="pokSalinBatal" class="btn-ios-secondary px-4 py-2 text-sm self-end">Batal</button>
    `, 'max-w-md');

    const tutup = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) tutup(); });
    popup.querySelector('#pokSalinBatal').onclick = tutup;
    popup.querySelector('#pokSalinSakti').onclick = async () => { tutup(); await copyTextToClipboard(kodeSakti); };
    popup.querySelector('#pokSalinMak').onclick = async () => { tutup(); await copyTextToClipboard(makSimab); };
}

async function copyTextToClipboard(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            showToast('Kode berhasil disalin!');
            return;
        }
        throw new Error('Clipboard API tidak tersedia');
    } catch (e) {
        // Fallback untuk browser/lingkungan yang tidak mendukung navigator.clipboard
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            showToast('Kode berhasil disalin!');
        } catch (err) {
            console.error('Gagal menyalin kode:', err);
            alert('Gagal menyalin kode. Kode: ' + text);
        }
    }
}

function openEditPokModal(idx) {
    if (!pokBolehTambahBaris()) { alert('Hanya admin yang dapat mengubah POK.'); return; }
    const item = window.rawPokData[idx];
    if (!item) { alert('Data tidak ditemukan.'); return; }

    const uraianEsc = String(item.uraian || '').replace(/"/g, '&quot;');

    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-1" style="color: var(--label);"><i class="fa-solid fa-pen mr-2"></i>Ubah POK</h3>
        <p class="text-xs mb-3 font-mono" style="color: var(--label-secondary);">${item.kode} <span style="opacity:0.6;">(${item.bidang || '-'})</span></p>
        <div class="space-y-3">
            <div>
                <label class="ios-label block mb-1">Uraian</label>
                <input id="pok-editUraian" type="text" value="${uraianEsc}" class="w-full rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500">
            </div>
            <div>
                <label class="ios-label block mb-1">Pagu</label>
                <input id="pok-editPagu" type="text" value="${Number(item.pagu || 0).toLocaleString('id-ID')}"
                    oninput="this.value = formatRibuan(this.value)"
                    class="w-full rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500 text-right">
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
            <button id="pok-editCancel" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="pok-editSave" class="btn-ios px-4 py-2 text-sm">
                <i class="fa-solid fa-floppy-disk mr-1"></i> Simpan
            </button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#pok-editCancel').onclick = () => overlay.remove();
    popup.querySelector('#pok-editSave').onclick = async function () {
        const btn = this;
        const uraianBaru = popup.querySelector('#pok-editUraian').value.trim();
        const paguBaru = Number(popup.querySelector('#pok-editPagu').value.replace(/\./g, '')) || 0;

        if (!uraianBaru) { alert('Uraian tidak boleh kosong.'); return; }

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menyimpan...';
        try {
            await waitSupabaseAuthReady();
            // Target update pakai docId (id baris Supabase = Kode+Seksi), BUKAN
            // 'kode' murni lagi -- soalnya 1 Kode bisa punya beberapa baris kalau
            // Seksi-nya beda.
            const { error } = await sb.from('pok').update({ uraian: uraianBaru, pagu: paguBaru }).eq('id', item.docId);
            if (error) throw new Error(error.message);
            overlay.remove();
            showToast('POK berhasil diubah');
            await loadPokData();
            pokKembaliKeBaris(item.kode);
        } catch (e) {
            alert('Gagal menyimpan: ' + (e.message || e));
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-1"></i> Simpan';
        }
    };
}
window.openEditPokModal = openEditPokModal;

// ========================================
// Popup total (akumulasi) sebuah baris induk: jumlah seluruh detail di bawahnya
// ========================================
function pokAkumulasi(items) {
    return items.reduce((t, r) => {
        t.pagu += Number(r.pagu) || 0; t.blokir += Number(r.blokir) || 0;
        t.realisasi += Number(r.realisasi) || 0; t.sisa += Number(r.sisa) || 0;
        t.detail += 1;
        return t;
    }, { pagu: 0, blokir: 0, realisasi: 0, sisa: 0, detail: 0 });
}
function openAkumulasiModal(kode, seksi) {
    const semua = pokGroupItemsForSeksi(seksi);
    const induk = semua.find(r => String(r.kode) === String(kode));
    const turunan = semua.filter(r => String(r.kode).startsWith(kode + '.'));
    const detail = turunan.filter(r => String(r.kode).split('.').length >= 7);
    const T = pokAkumulasi(detail);
    const n = x => Number(x || 0).toLocaleString('id-ID');
    const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const efektif = T.pagu - T.blokir;
    const persen = efektif > 0 ? Math.min((T.realisasi / efektif) * 100, 100) : 0;
    const warnaBar = persen >= 90 ? '#34C759' : (persen >= 50 ? '#0071E3' : '#FF9F0A');
    const kartu = (label, nilai, warna) => `<div class="rounded-xl p-3" style="background: var(--sidebar-bg, #f5f5f7);"><div class="text-[11px]" style="color: var(--label-secondary);">${label}</div><div class="text-[16px] font-semibold mt-0.5" style="color:${warna || 'var(--label)'};">${n(nilai)}</div></div>`;

    // rincian per anak langsung
    const tingkat = String(kode).split('.').length + 1;
    const anak = semua.filter(r => String(r.kode).startsWith(kode + '.') && String(r.kode).split('.').length === tingkat)
        .sort((a, b) => String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true }));
    const barisAnak = anak.map(a => {
        const d = turunan.filter(r => (String(r.kode) === String(a.kode) || String(r.kode).startsWith(a.kode + '.')) && String(r.kode).split('.').length >= 7);
        const t = pokAkumulasi(d);
        const kd = String(a.kode).split('.').pop();
        return `<tr style="border-top: 1px solid var(--divider);">
            <td class="p-2 text-right text-[11.5px] whitespace-nowrap font-mono" style="color: var(--label-secondary);">${esc(kd)}</td>
            <td class="p-2 text-[12.5px]">${esc(a.uraian)}</td>
            <td class="p-2 text-right whitespace-nowrap">${n(t.pagu)}</td>
            <td class="p-2 text-right whitespace-nowrap">${n(t.blokir)}</td>
            <td class="p-2 text-right whitespace-nowrap">${n(t.realisasi)}</td>
            <td class="p-2 text-right whitespace-nowrap" style="${t.sisa < 0 ? 'color:#FF3B30;font-weight:600;' : ''}">${n(t.sisa)}</td></tr>`;
    }).join('');

    const { overlay, popup } = commonOpenOverlay(`
        <div class="flex items-start justify-between gap-3 mb-3">
            <div class="min-w-0">
                <h3 class="text-[16px] font-semibold" style="color: var(--label);">${esc(induk ? induk.uraian : kode)}</h3>
                <p class="text-xs font-mono mt-0.5" style="color: var(--label-secondary);">${esc(kode)} &middot; ${T.detail} detail</p>
            </div>
            <button id="pok-akumClose" class="text-xl leading-none px-2" style="color: var(--label-secondary);">&times;</button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
            ${kartu('Pagu', T.pagu)}${kartu('Blokir', T.blokir)}${kartu('Realisasi', T.realisasi)}${kartu('Sisa', T.sisa, T.sisa < 0 ? '#FF3B30' : '#16a34a')}
        </div>
        <div class="mb-1 flex justify-between text-[11px]" style="color: var(--label-secondary);"><span>Realisasi terhadap pagu efektif (pagu &minus; blokir)</span><span>${persen.toFixed(1)}%</span></div>
        <div class="w-full rounded-full h-2 mb-4" style="background: var(--field-bg, #e5e7eb);"><div class="h-2 rounded-full" style="width:${persen}%; background:${warnaBar};"></div></div>
        ${anak.length ? `
        <div class="rounded-xl overflow-auto" style="border:1px solid var(--divider); max-height:45vh;">
            <table class="w-full text-[12.5px]" style="border-collapse:collapse;">
                <thead style="position:sticky;top:0;background:var(--sidebar-bg,#f5f5f7);"><tr class="text-[11px]" style="color: var(--label-secondary);">
                    <th class="p-2 text-right">Kode</th><th class="p-2 text-left">Uraian</th><th class="p-2 text-right">Pagu</th><th class="p-2 text-right">Blokir</th><th class="p-2 text-right">Realisasi</th><th class="p-2 text-right">Sisa</th>
                </tr></thead><tbody>${barisAnak}</tbody>
            </table>
        </div>` : ''}
    `, 'max-w-3xl');
    popup.querySelector('#pok-akumClose').onclick = () => overlay.remove();
}
window.openAkumulasiModal = openAkumulasiModal;

// ========================================
// Hapus Baris POK (admin/superadmin). Baris induk dihapus beserta seluruh isinya.
// ========================================
function openHapusBarisModal(idx, seksi) {
    if (!pokBolehTambahBaris()) { alert('Hanya admin yang dapat menghapus baris POK.'); return; }
    const item = window.rawPokData[idx];
    if (!item) { alert('Data tidak ditemukan.'); return; }
    const kode = String(item.kode);
    const semua = pokGroupItemsForSeksi(seksi || (item.bidang || 'Lainnya'));
    const target = semua.filter(r => String(r.kode) === kode || String(r.kode).startsWith(kode + '.'));
    const ids = target.map(r => r.docId).filter(Boolean);
    if (!ids.length) { alert('Tidak ada baris yang dapat dihapus.'); return; }
    const kodeSet = new Set(target.map(r => String(r.kode)));
    const dipakai = (window.kegiatanRowsCache || []).filter(k => kodeSet.has(String(k.mak || '').trim())
        && Number(k.tahun) === Number(item.tahun) && k.kantor_id === item.kantorId).length;
    const totalPagu = target.reduce((t, r) => t + (Number(r.pagu) || 0), 0);
    const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-1" style="color: var(--ios-red);"><i class="fa-solid fa-trash mr-2"></i>Hapus Baris POK</h3>
        <p class="text-xs mb-3 font-mono" style="color: var(--label-secondary);">${esc(kode)} <span style="opacity:0.6;">(${esc(item.bidang || '-')})</span></p>
        <p class="text-sm mb-2" style="color: var(--label);">${esc(item.uraian)}</p>
        <div class="rounded-xl p-3 text-sm mb-3" style="background: var(--sidebar-bg, #f5f5f7); color: var(--label);">
            ${ids.length} baris akan dihapus${ids.length > 1 ? ' (baris ini beserta seluruh isinya)' : ''}<br>
            Total pagu yang ikut hilang: <b>${totalPagu.toLocaleString('id-ID')}</b>
        </div>
        ${dipakai ? `<div class="rounded-xl p-3 text-sm mb-3 font-semibold" style="background: rgba(255,59,48,0.1); color: #b91c1c;">&#9888; Dipakai ${dipakai} kegiatan. Kegiatan itu akan kehilangan induk POK-nya.</div>` : ''}
        <p class="text-xs mb-3" style="color: var(--label-secondary);">Tindakan ini tidak bisa dibatalkan.</p>
        <div class="flex justify-end gap-2">
            <button id="pok-delCancel" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="pok-delOk" class="px-4 py-2 text-sm rounded-xl font-semibold" style="background: var(--ios-red); color: #fff;"><i class="fa-solid fa-trash mr-1"></i> Hapus</button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#pok-delCancel').onclick = () => overlay.remove();
    popup.querySelector('#pok-delOk').onclick = async function () {
        const btn = this;
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menghapus...';
        try {
            await waitSupabaseAuthReady();
            const { error } = await sb.from('pok').delete().in('id', ids);
            if (error) throw new Error(error.message);
            overlay.remove();
            showToast(`${ids.length} baris POK dihapus`);
            await loadPokData();
            const induk = kode.split('.').slice(0, -1).join('.');
            if (induk.split('.').length >= 3) pokKembaliKeBaris(induk);
        } catch (e) {
            alert('Gagal menghapus: ' + (e.message || e));
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-trash mr-1"></i> Hapus';
        }
    };
}
window.openHapusBarisModal = openHapusBarisModal;

// ========================================
// Pindah Seksi (admin/superadmin): memindahkan baris beserta seluruh isinya ke Seksi lain bila salah mapping.
// Id baris = Kode__Seksi, jadi id ikut diganti; Blokir/Kegiatan terhubung lewat Kode sehingga tidak terpengaruh.
// ========================================
function openPindahSeksiModal(idx) {
    if (!pokBolehTambahBaris()) { alert('Hanya admin yang dapat memindahkan baris POK.'); return; }
    const item = window.rawPokData[idx];
    if (!item) { alert('Data tidak ditemukan.'); return; }
    const asal = item.bidang || '', kode = String(item.kode);
    const target = (window.rawPokData || []).filter(r => (r.bidang || '') === asal && (String(r.kode) === kode || String(r.kode).startsWith(kode + '.')));
    if (!target.length) { alert('Tidak ada baris yang dapat dipindahkan.'); return; }
    const daftar = Array.from(new Set((window.rawPokData || []).map(r => r.bidang).filter(Boolean))).filter(x => x !== asal).sort();
    if (!daftar.length) { alert('Tidak ada Seksi lain sebagai tujuan.'); return; }
    const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const totalPagu = target.reduce((t, r) => t + (Number(r.pagu) || 0), 0);
    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-1"><i class="fa-solid fa-right-left mr-2" style="color: var(--ios-blue);"></i>Pindah Seksi</h3>
        <p class="text-xs mb-3 font-mono" style="color: var(--label-secondary);">${esc(kode)} <span style="opacity:0.6;">(Seksi sekarang: ${esc(asal || '-')})</span></p>
        <p class="text-sm mb-2" style="color: var(--label);">${esc(item.uraian)}</p>
        <div class="rounded-xl p-3 text-sm mb-3" style="background: var(--sidebar-bg, #f5f5f7); color: var(--label);">
            ${target.length} baris akan dipindahkan${target.length > 1 ? ' (baris ini beserta seluruh isinya)' : ''}<br>
            Total pagu: <b>${totalPagu.toLocaleString('id-ID')}</b>
        </div>
        <label class="ios-label block mb-1">Pindahkan ke Seksi</label>
        <select id="pok-pdSeksi" class="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white mb-3">${daftar.map(x => `<option>${esc(x)}</option>`).join('')}</select>
        <div class="flex justify-end gap-2">
            <button id="pok-pdBatal" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="pok-pdOk" class="px-4 py-2 text-sm rounded-xl font-semibold" style="background: var(--ios-blue); color: #fff;"><i class="fa-solid fa-right-left mr-1"></i> Pindahkan</button>
        </div>
    `, 'max-w-md');
    popup.querySelector('#pok-pdBatal').onclick = () => overlay.remove();
    popup.querySelector('#pok-pdOk').onclick = async function () {
        const btn = this, baru = popup.querySelector('#pok-pdSeksi').value;
        const ada = new Set((window.rawPokData || []).map(r => r.docId));
        // Kode yang sama sudah ada di Seksi tujuan: digabung bila salah satunya kosong (pagu 0); bila keduanya berpagu, dibatalkan.
        const idTujuan = new Map((window.rawPokData || []).filter(r => (r.bidang || '') === baru).map(r => [String(r.kode), r]));
        const hapusTujuan = [], hapusAsal = new Set(), nyata = [];
        target.forEach(r => {
            const t = idTujuan.get(String(r.kode)); if (!t) return;
            if (!(Number(t.pagu) || 0)) hapusTujuan.push(t.docId);          // baris di tujuan kosong: diganti baris yang dipindah
            else if (!(Number(r.pagu) || 0)) hapusAsal.add(r.docId);        // baris yang dipindah kosong: cukup dibuang, sudah ada di tujuan
            else nyata.push(r.kode);
        });
        if (nyata.length) { alert('Kode berikut sudah berpagu di kedua Seksi (' + (asal || '-') + ' dan ' + baru + '): ' + nyata.slice(0, 5).join(', ') + (nyata.length > 5 ? ' dst.' : '') + '. Selesaikan dulu secara manual (ubah pagu atau hapus salah satunya).'); return; }
        if ((hapusTujuan.length || hapusAsal.size) && !confirm('Ada ' + (hapusTujuan.length + hapusAsal.size) + ' baris dengan kode yang sama di Seksi ' + baru + ' dan salah satunya berpagu 0. Digabung otomatis (baris kosongnya dibuang). Lanjutkan?')) return;
        btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Memindahkan...';
        try {
            await waitSupabaseAuthReady();
            // induk (tingkat >= 3 segmen) yang belum ada di Seksi tujuan disalin (pagu 0), sama seperti saat Tambah Baris
            const dasar = { ba: item.ba || null, es_i: item.es1 || null, prog: item.prog || null, satker: item.satker || null, kppn: item.kppn || null, kantor_id: item.kantorId, tahun: item.tahun };
            const segs = kode.split('.'), induk = [];
            for (let n = 3; n < segs.length; n++) {
                const k = segs.slice(0, n).join('.');
                if (ada.has(k + '__' + baru)) continue;
                const a = (window.rawPokData || []).find(r => String(r.kode) === k);
                induk.push({ id: k + '__' + baru, kode: k, uraian: a ? a.uraian : k, pagu: 0, sd: null, seksi: baru, ...dasar });
            }
            if (induk.length) { const { error } = await sb.from('pok').insert(induk); if (error) throw new Error(error.message); }
            const buang = hapusTujuan.concat([...hapusAsal]);
            if (buang.length) { const { error } = await sb.from('pok').delete().in('id', buang); if (error) throw new Error(error.message); }
            let n = 0;
            for (const r of target) {
                if (hapusAsal.has(r.docId)) continue;
                const { error } = await sb.from('pok').update({ id: String(r.kode) + '__' + baru, seksi: baru }).eq('id', r.docId);
                if (error) throw new Error(error.message + (n ? ' (' + n + ' baris sudah terpindah; muat ulang lalu ulangi untuk sisanya)' : ''));
                n++;
            }
            overlay.remove();
            showToast(`${n} baris dipindahkan ke Seksi ${baru}`);
            await loadPokData();
        } catch (e) {
            alert('Gagal memindahkan: ' + (e.message || e));
            btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-left mr-1"></i> Pindahkan';
        }
    };
}
window.openPindahSeksiModal = openPindahSeksiModal;

// ========================================
// Tambah Baris POK (RO, Komponen, Sub Komponen, Akun, Detail)
// Hanya admin/superadmin. Baris baru dibuat di Seksi terpilih; induk yang belum
// ada di Seksi itu dibuatkan otomatis (disalin dari Seksi lain).
// ========================================
const POK_TINGKAT = {
    3: { nama: 'Output (RO)', contoh: '4796.AEF.002', cek: /^[A-Za-z0-9]{4}\.[A-Za-z0-9]{3}\.\d{3}$/, bantuan: 'Kode lengkap: 4 karakter.3 karakter.3 angka, mis. 4796.AEF.002' },
    4: { nama: 'Komponen', contoh: '100', cek: /^\d{3}$/, bantuan: '3 angka, mis. 100' },
    5: { nama: 'Sub Komponen', contoh: 'A', cek: /^[A-Za-z0-9]{1,2}$/, bantuan: 'Huruf/kode, mis. A' },
    6: { nama: 'Akun', contoh: '521211', cek: /^\d{6}$/, bantuan: '6 angka, mis. 521211' },
    7: { nama: 'Detail', contoh: '01', cek: /^\d{2,3}$/, bantuan: '2 angka urut, mis. 05' }
};
// Setelah data dimuat ulang, gulir kembali ke baris yang barusan diubah dan beri sorotan singkat.
function pokKembaliKeBaris(kode) {
    setTimeout(() => {
        const tr = document.querySelector('#pok-tbody tr[data-kode="' + String(kode).replace(/"/g, '') + '"]');
        if (!tr) return;
        tr.scrollIntoView({ block: 'center' });
        const lama = tr.style.transition, bg = tr.style.background;
        tr.style.transition = 'background .4s';
        tr.style.background = 'rgba(255,214,10,0.45)';
        setTimeout(() => { tr.style.background = bg; tr.style.transition = lama; }, 1600);
    }, 60);
}

function pokBolehTambahBaris() {
    return localStorage.getItem('admin') === '1' || localStorage.getItem('superadmin') === '1';
}
function pokKodeSaran(induk, tingkat) {
    const anak = (window.rawPokData || []).filter(r => String(r.kode).startsWith(induk + '.') && String(r.kode).split('.').length === tingkat);
    if (tingkat === 7) {
        const mx = anak.reduce((m, r) => Math.max(m, parseInt(String(r.kode).split('.')[6], 10) || 0), 0);
        return String(mx + 1).padStart(2, '0');
    }
    if (tingkat === 5) {
        const huruf = anak.map(r => String(r.kode).split('.')[4]).filter(x => /^[A-Z]$/.test(x)).sort();
        return huruf.length ? String.fromCharCode(huruf[huruf.length - 1].charCodeAt(0) + 1) : 'A';
    }
    return '';
}
function openTambahBarisModal(idx, tingkatRO) {
    if (!pokBolehTambahBaris()) { alert('Hanya admin yang dapat menambah baris POK.'); return; }
    const induk = tingkatRO ? null : window.rawPokData[idx];
    if (!tingkatRO && !induk) { alert('Data tidak ditemukan.'); return; }
    const kodeInduk = induk ? String(induk.kode) : '';
    const tingkat = induk ? kodeInduk.split('.').length + 1 : 3;
    const t = POK_TINGKAT[tingkat];
    if (!t) { alert('Detail tidak bisa diberi turunan.'); return; }
    const seksiList = Array.from(new Set((window.rawPokData || []).map(r => r.bidang).filter(Boolean))).sort();
    const seksiAwal = (induk && induk.bidang) || seksiList[0] || 'Umum';
    const saran = induk ? pokKodeSaran(kodeInduk, tingkat) : '';
    const esc = v => String(v ?? '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const detail = tingkat === 7;

    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-1" style="color: var(--label);"><i class="fa-solid fa-circle-plus mr-2" style="color:#34C759;"></i>Tambah ${t.nama}</h3>
        <p class="text-xs mb-3" style="color: var(--label-secondary);">${induk ? `Di dalam: <span class="font-mono">${esc(kodeInduk)}</span> &mdash; ${esc(induk.uraian)}` : 'Output (RO) baru di tingkat teratas'}</p>
        <div class="space-y-3">
            <div>
                <label class="ios-label block mb-1">Kode ${t.nama}</label>
                <div class="flex items-center gap-2">
                    ${induk ? `<span class="font-mono text-xs whitespace-nowrap" style="color: var(--label-secondary);">${esc(kodeInduk)}.</span>` : ''}
                    <input id="pok-addKode" type="text" value="${esc(saran)}" placeholder="${esc(t.contoh)}" class="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono">
                </div>
                <p class="text-[11px] mt-1" style="color: var(--label-secondary);">${t.bantuan}</p>
            </div>
            <div>
                <label class="ios-label block mb-1">Uraian</label>
                <input id="pok-addUraian" type="text" class="w-full rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500">
            </div>
            ${detail ? `
            <div class="grid grid-cols-2 gap-3">
                <div>
                    <label class="ios-label block mb-1">Pagu</label>
                    <input id="pok-addPagu" type="text" value="0" oninput="this.value = formatRibuan(this.value)" class="w-full rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500 text-right">
                </div>
                <div>
                    <label class="ios-label block mb-1">SD/CP</label>
                    <select id="pok-addSd" class="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white"><option>RM</option><option>PNBP</option></select>
                </div>
            </div>` : ''}
            <div>
                <label class="ios-label block mb-1">Seksi</label>
                <select id="pok-addSeksi" class="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white">
                    ${seksiList.map(x => `<option ${x === seksiAwal ? 'selected' : ''}>${esc(x)}</option>`).join('')}
                </select>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
            <button id="pok-addCancel" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="pok-addSave" class="btn-ios px-4 py-2 text-sm"><i class="fa-solid fa-floppy-disk mr-1"></i> Simpan</button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#pok-addCancel').onclick = () => overlay.remove();
    popup.querySelector('#pok-addSave').onclick = async function () {
        const btn = this;
        const bagian = popup.querySelector('#pok-addKode').value.trim().toUpperCase();
        const uraian = popup.querySelector('#pok-addUraian').value.trim();
        const seksi = popup.querySelector('#pok-addSeksi').value;
        if (!t.cek.test(bagian)) { alert('Kode tidak sesuai format. ' + t.bantuan); return; }
        if (!uraian) { alert('Uraian tidak boleh kosong.'); return; }
        const kode = induk ? kodeInduk + '.' + bagian : bagian;
        const id = kode + '__' + seksi;
        if ((window.rawPokData || []).some(r => r.docId === id)) { alert('Baris dengan kode ' + kode + ' sudah ada di seksi ' + seksi + '.'); return; }
        const pagu = detail ? (Number(popup.querySelector('#pok-addPagu').value.replace(/\./g, '')) || 0) : 0;
        const sd = detail ? popup.querySelector('#pok-addSd').value : null;

        // contoh baris untuk menyalin ba/es_i/prog/satker/kppn
        const contoh = induk || (window.rawPokData || [])[0] || {};
        const kantor = getKantorAktif();
        const tahun = await getTahunAktif();
        const dasar = { ba: contoh.ba || null, es_i: contoh.es1 || null, prog: contoh.prog || null, satker: contoh.satker || null, kppn: contoh.kppn || null, kantor_id: kantor, tahun };
        const baris = [];
        // induk yang belum ada di seksi ini -> salin dari seksi lain (pagu 0)
        const segs = kode.split('.');
        for (let n = 3; n < segs.length; n++) {
            const k = segs.slice(0, n).join('.');
            if ((window.rawPokData || []).some(r => r.docId === k + '__' + seksi)) continue;
            const asal = (window.rawPokData || []).find(r => r.kode === k);
            baris.push({ id: k + '__' + seksi, kode: k, uraian: asal ? asal.uraian : k, pagu: 0, sd: null, seksi, ...dasar });
        }
        baris.push({ id, kode, uraian, pagu, sd, seksi, ...dasar });

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menyimpan...';
        try {
            await waitSupabaseAuthReady();
            const { error } = await sb.from('pok').insert(baris);
            if (error) throw new Error(error.message);
            overlay.remove();
            showToast(`${t.nama} ${kode} ditambahkan` + (baris.length > 1 ? ` (+${baris.length - 1} induk)` : ''));
            if (window.pokUtuh) window.expandedCodes.add(POK_UTUH_KEY + '::' + segs.slice(0, 3).join('.'));
            else window.expandedCodes.add(seksi + '::' + segs.slice(0, 3).join('.'));
            await loadPokData();
            pokKembaliKeBaris(kode);
        } catch (e) {
            alert('Gagal menyimpan: ' + (e.message || e));
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-1"></i> Simpan';
        }
    };
}
window.openTambahBarisModal = openTambahBarisModal;

// ========================================
// Atur Blokir (tabel 'blokir': id = Kode POK, nilai, kantor_id, tahun)
// Hanya admin/superadmin. Blokir dikunci per Kode (sama seperti perhitungan
// di loadPokData) -- jadi kalau Kode yang sama ada di beberapa Seksi, nilainya
// berlaku untuk semuanya.
// ========================================
function openBlokirModal(idx) {
    const item = window.rawPokData[idx];
    if (!item) { alert('Data tidak ditemukan.'); return; }
    if (localStorage.getItem('admin') !== '1' && localStorage.getItem('superadmin') !== '1') {
        alert('Hanya admin yang dapat mengatur blokir.'); return;
    }

    const pagu = Number(item.pagu || 0);
    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-1" style="color: var(--label);"><i class="fa-solid fa-ban mr-2"></i>Atur Blokir</h3>
        <p class="text-xs mb-1 font-mono" style="color: var(--label-secondary);">${item.kode} <span style="opacity:0.6;">(${item.bidang || '-'})</span></p>
        <p class="text-xs mb-3" style="color: var(--label);">${item.uraian || ''}</p>
        <div class="space-y-3">
            <div class="flex justify-between text-sm">
                <span style="color: var(--label-secondary);">Pagu</span>
                <span class="font-semibold">${pagu.toLocaleString('id-ID')}</span>
            </div>
            <div>
                <label class="ios-label block mb-1">Nilai Blokir</label>
                <input id="pok-blokirNilai" type="text" value="${Number(item.blokir || 0).toLocaleString('id-ID')}"
                    oninput="this.value = formatRibuan(this.value)"
                    class="w-full rounded-xl border border-slate-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500 text-right">
                <p class="text-[11px] mt-1" style="color: var(--label-secondary);">Isi 0 untuk menghapus blokir.</p>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
            <button id="pok-blokirCancel" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="pok-blokirSave" class="btn-ios px-4 py-2 text-sm">
                <i class="fa-solid fa-floppy-disk mr-1"></i> Simpan
            </button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#pok-blokirCancel').onclick = () => overlay.remove();
    popup.querySelector('#pok-blokirSave').onclick = async function () {
        const btn = this;
        const nilai = Number(popup.querySelector('#pok-blokirNilai').value.replace(/\./g, '')) || 0;
        if (nilai < 0) { alert('Nilai blokir tidak boleh negatif.'); return; }
        if (nilai > pagu && !confirm(`Nilai blokir (${nilai.toLocaleString('id-ID')}) melebihi pagu (${pagu.toLocaleString('id-ID')}). Tetap simpan?`)) return;

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menyimpan...';
        try {
            await waitSupabaseAuthReady();
            const kantorId = item.kantorId, tahun = Number(item.tahun);
            if (nilai === 0) {
                const { error } = await sb.from('blokir').delete()
                    .eq('id', item.kode).eq('kantor_id', kantorId).eq('tahun', tahun);
                if (error) throw new Error(error.message);
            } else {
                const { error } = await sb.from('blokir').upsert(
                    { id: item.kode, nilai, kantor_id: kantorId, tahun },
                    { onConflict: 'id,kantor_id,tahun' }
                );
                if (error) throw new Error(error.message);
            }
            overlay.remove();
            showToast('Blokir berhasil disimpan');
            await loadPokData();
            pokKembaliKeBaris(item.kode);
        } catch (e) {
            alert('Gagal menyimpan: ' + (e.message || e));
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-1"></i> Simpan';
        }
    };
}
window.openBlokirModal = openBlokirModal;

function renderPok() {
    const tbody = document.getElementById('pok-tbody');
    if (!tbody) return;

    if (!window.rawPokData || window.rawPokData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center p-8" style="color: var(--label-secondary);">
            <i class="fa-solid fa-folder-open text-2xl mb-2 block" style="color: var(--label-secondary); opacity: 0.5;"></i>
            Data POK belum ada untuk kantor/tahun anggaran ini.
        </td></tr>`;
        return;
    }

    const uniqueMap = new Map();
    window.rawPokData.forEach(item => {
        uniqueMap.set(String(item.kode) + '|' + (item.bidang || ''), item);
    });
    // Baris <3 segmen (cuma Kegiatan, atau Kegiatan+KRO) TIDAK ditampilkan
    // sama sekali -- grup Seksi mulai dari level RO (3 segmen) ke bawah.
    let uniqueData = Array.from(uniqueMap.values()).filter(item => String(item.kode).split('.').length >= 3);
    uniqueData = commonFilterSumber(uniqueData, window.pokSdFilter, i => i.kode, i => i.sumber);

    const keyword = (document.getElementById("searchPok")?.value || "").toLowerCase().trim();

    // Kelompokkan berdasarkan Seksi (kolom I), urutan sesuai kemunculan pertama di data
    const groups = new Map(); // seksi -> array item
    if (window.pokUtuh) {
        const perKode = new Map();
        uniqueData.forEach(item => { if (!perKode.has(String(item.kode))) perKode.set(String(item.kode), item); });
        groups.set(POK_UTUH_KEY, Array.from(perKode.values()).sort(pokKodeUrut));
    } else {
        uniqueData.forEach(item => {
            const seksi = item.bidang || 'Lainnya';
            if (!groups.has(seksi)) groups.set(seksi, []);
            groups.get(seksi).push(item);
        });
    }

    const pokRenderRow = (i, seksi, groupItems) => {
        const c = String(i.kode);
        const uraian = String(i.uraian || "").toLowerCase();

        // "Akar" (isParent) sekarang RELATIF terhadap Seksi ini saja -- baris
        // yang TIDAK punya leluhur lain di dalam groupItems (dataset Seksi
        // yang sama) dianggap akar, TERLEPAS dari berapa segmen kode-nya.
        // Ini WAJIB begini karena 1 baris kode & turunannya bisa saja
        // ditandai Seksi yang BEDA-BEDA (mis. baris "4798.FAK" masuk Seksi
        // "Umum", tapi turunan "4798.FAK.001.xxx" ditandai Seksi "HI") --
        // patokan "selalu 2 segmen" salah total buat kasus begini.
        const hasChildren = groupItems.some(ch => String(ch.kode).startsWith(c + '.'));
        const isParent = !groupItems.some(other => String(other.kode) !== c && c.startsWith(String(other.kode) + '.'));
        const isLeaf = !hasChildren;
        const isChildVisible = Array.from(window.expandedCodes).some(k => {
            if (!k.startsWith(seksi + '::')) return false;
            const p = k.slice((seksi + '::').length);
            return c.startsWith(p + '.') || c === p;
        });

        if (!isParent && !isChildVisible) return '';

        const isMatch = keyword && (c.toLowerCase().includes(keyword) || uraian.includes(keyword));

        // Tampilan ala Kertas Kerja DIPA (hanya visual; data/aksi tidak berubah):
        // RO/Komponen = normal, Sub Output (huruf) = miring, Akun = bergaris bawah,
        // Detail = menjorok + awalan "- " berwarna menurut sumber dana (RM hijau, PNBP merah).
        const depth = c.split('.').length;
        const isDetail = depth >= 7;
        const sdColor = i.sumber === 'PNBP' ? '#dc2626' : '#16a34a';
        // Baris yang sedang dibuka diberi latar biru muda + garis kiri; anak-anaknya
        // yang ikut tampil diberi latar lebih tipis supaya satu grup mudah dibaca.
        const isExpandedRow = window.expandedCodes.has(seksi + '::' + c);
        const rowBg = isExpandedRow ? '#E3EEFF' : (isChildVisible ? '#F3F8FF' : '#fff');
        const rowEdge = isExpandedRow ? 'open' : (isChildVisible ? 'child' : '');
        const rowStyle = isMatch ? 'background: rgba(255,214,10,0.22);' : 'background:' + rowBg + ';';
        let textStyle = 'font-weight:400; color: var(--label);';
        if (depth === 5) textStyle += ' font-style:italic;';
        if (depth === 6) textStyle += ' font-size:12px;';
        if (isDetail) textStyle = `font-weight:400; font-size:11.5px; color:${sdColor};`;
        const paddingLeft = isDetail ? 30 : 10;
        const segs = c.split('.');
        const kodeTampil = depth <= 3 ? c : segs[segs.length - 1];
        const uraianHtml = (depth === 6 ? '<span style="text-decoration:underline;">' + i.uraian + '</span>' : (isDetail ? '- ' + i.uraian : i.uraian));

        const expandKey = seksi + '::' + c;

        const pagu = Number(i.pagu || 0);
        const blokir = Number(i.blokir || 0);
        const realisasi = Number(i.realisasi || 0);
        const sisa = Number(i.sisa || 0);
        const paguEfektif = pagu - blokir;
        const persenRealisasi = paguEfektif > 0 ? Math.min((realisasi / paguEfektif) * 100, 100) : 0;
        const barColor = persenRealisasi >= 90 ? '#34C759' : (persenRealisasi >= 50 ? '#0071E3' : '#FF9F0A');
        const sisaStyle = sisa < 0 ? 'color: #FF3B30; font-weight:600;' : 'color: var(--label);';

        return `<tr data-kode="${c}" data-seksi="${seksi}" data-edge="${rowEdge}" class="cursor-pointer transition pok-row" style="${rowStyle} border-bottom: 1px solid var(--divider);" onclick="toggleExpand('${c}', '${seksi}')">
            <td class="p-2 text-[11.5px] whitespace-nowrap text-right align-top" style="color: var(--label);" title="${c}">${kodeTampil}</td>
            <td class="p-2 align-top" style="${textStyle} padding-left:${paddingLeft}px">
                <span class="whitespace-normal break-words${hasChildren ? ' pok-akum' : ''}"${hasChildren ? ` onclick="event.stopPropagation();openAkumulasiModal('${c}','${seksi}')" title="Klik untuk melihat total pagu, blokir, realisasi, dan sisa"` : ''}>${uraianHtml}</span>
                ${hasChildren ? (window.expandedCodes.has(expandKey) ? ' <i class="fa-solid fa-chevron-down text-[10px]" style="color: var(--label-secondary);"></i>' : ' <i class="fa-solid fa-chevron-right text-[10px]" style="color: var(--label-secondary);"></i>') : ''}
            </td>
            <td class="p-2 text-right whitespace-nowrap align-top" style="color: ${isDetail ? sdColor : 'var(--label)'};">${pagu.toLocaleString('id-ID')}</td>
            <td class="p-2 text-right whitespace-nowrap align-top" style="color: var(--label);">${Number(i.blokir || 0).toLocaleString('id-ID')}</td>
            <td class="p-2 text-right whitespace-nowrap align-top">
                <div style="color: var(--label);">${realisasi.toLocaleString('id-ID')}</div>
            </td>
            <td class="p-2 text-right whitespace-nowrap align-top" style="${sisaStyle}">${sisa.toLocaleString('id-ID')}</td>
            <td class="p-2 text-center whitespace-nowrap align-top" style="color: var(--label-secondary);">${i.sumber || '-'}</td>
            <td class="p-2 text-center whitespace-nowrap align-top">
                ${(() => {
                    // Aksi baris: satu tombol titik tiga membuka menu (gaya sama dengan halaman Kegiatan)
                    const ix = window.rawPokData.indexOf(i);
                    const mi = (ik, label, js, warna) => `<button type="button" class="kg-mi" onclick="event.stopPropagation();kgTutupMenu();${js}"><i class="fa-solid ${ik}"${warna ? ` style="color:${warna}"` : ''}></i><span>${label}</span></button>`;
                    const it = [];
                    if (depth <= 6 && pokBolehTambahBaris()) it.push(mi('fa-circle-plus', POK_TINGKAT[depth + 1] ? 'Tambah ' + POK_TINGKAT[depth + 1].nama.toLowerCase() + ' di dalam baris ini' : 'Tambah baris', `openTambahBarisModal(${ix})`, '#34C759'));
                    if (isLeaf) {
                        it.push(mi('fa-plus', 'Rekam', `openRekamModal(${ix})`, 'var(--ios-blue)'));
                        it.push(mi('fa-circle-info', 'Detil', `openDetilModal('${c}')`, 'var(--label)'));
                        it.push(mi('fa-copy', 'Salin kode akun lengkap', `copyKodeAkun(${ix})`, 'var(--ios-amber)'));
                        it.push(mi('fa-download', 'Unduh daftar kegiatan (PDF / Excel)', `pokUnduhKegiatan(${ix})`, 'var(--ios-green)'));
                        if (pokBolehTambahBaris()) it.push(mi('fa-pen', 'Ubah uraian/pagu', `openEditPokModal(${ix})`, 'var(--label-secondary)'));
                        if (localStorage.getItem('admin') === '1' || localStorage.getItem('superadmin') === '1') it.push(mi('fa-ban', 'Atur blokir', `openBlokirModal(${ix})`, 'var(--ios-red)'));
                    }
                    if (pokBolehTambahBaris()) it.push(mi('fa-right-left', 'Pindah seksi' + (hasChildren ? ' (beserta isinya)' : ''), `openPindahSeksiModal(${ix})`, 'var(--ios-blue)'));
                    const hapus = pokBolehTambahBaris() ? mi('fa-trash', 'Hapus baris' + (hasChildren ? ' beserta seluruh isinya' : ''), `openHapusBarisModal(${ix}, '${seksi}')`, '#ef4444') : '';
                    if (!it.length && !hapus) return '';
                    // Baris RO (3 segmen): tombol langsung untuk ganti seksi bila salah mapping
                    const tombolSeksi = (pokBolehTambahBaris() && String(i.kode).split('.').length === 3)
                        ? `<button type="button" class="kg-btn-menu" title="Ganti seksi (sekarang: ${String(i.bidang || '-').replace(/"/g, '')})" style="display:inline-flex;align-items:center;justify-content:center;margin-right:6px;color:var(--ios-blue)" onclick="event.stopPropagation();openPindahSeksiModal(${ix})"><i class="fa-solid fa-right-left"></i></button>` : '';
                    return tombolSeksi + `<button type="button" class="kg-btn-menu" title="Aksi" style="display:inline-flex;align-items:center;justify-content:center" onclick="event.stopPropagation();kgToggleMenu(this)"><i class="fa-solid fa-ellipsis-vertical"></i></button><div class="kg-menu" onclick="event.stopPropagation()">${it.join('')}${(it.length && hapus) ? '<div class="kg-mi-sep"></div>' : ''}${hapus}</div>`;
                })()}
            </td>
        </tr>`;
    };

    const groupHeaderRow = (seksi, count, isOpen) => `
        <tr class="select-none">
            <td colspan="8" class="p-3 font-bold text-sm" style="${pokSeksiBadgeClass(seksi)}">
                <div class="flex items-center gap-3 flex-wrap">
                    <div class="cursor-pointer flex items-center" onclick="toggleSeksiGroup('${seksi}')">
                        <i class="fa-solid ${isOpen ? 'fa-chevron-down' : 'fa-chevron-right'} text-xs mr-2"></i>
                        ${seksi}
                        <span class="ml-2 font-normal text-xs opacity-70">(${count} item)</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button onclick="event.stopPropagation();downloadSeksiPDF('${seksi}')"
                            class="px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition" style="background: #FF3B30; color: #fff;">
                            <i class="fa-solid fa-file-pdf"></i> PDF
                        </button>
                        <button onclick="event.stopPropagation();downloadSeksiExcel('${seksi}')"
                            class="px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition" style="background: #34C759; color: #fff;">
                            <i class="fa-solid fa-file-excel"></i> Excel
                        </button>
                    </div>
                </div>
            </td>
        </tr>`;

    const columnSubHeaderRow = () => `
        <tr class="text-[12px]" style="color: var(--label);">
            <td class="p-2 text-center font-bold" style="background:#fff;">Kode</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Program/ Kegiatan/ Output/ Sub Output/ Komponen</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Pagu</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Blokir</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Realisasi</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Sisa</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">SD/CP</td>
            <td class="p-2 text-center font-bold" style="background:#fff;">Aksi</td>
        </tr>`;

    let html = '';
    groups.forEach((items, seksi) => {
        if (window.pokUtuh) {
            html += `
        <tr class="select-none">
            <td colspan="8" class="p-3">
                <div class="flex items-center gap-3 flex-wrap">
                    <span class="font-bold text-sm" style="color: var(--label);">POK Utuh <span class="ml-1 font-normal text-xs opacity-70">(${items.length} item)</span></span>
                    <div class="flex items-center gap-2 shrink-0 ml-auto">
                        <button onclick="event.stopPropagation();downloadSeksiPDF('${POK_UTUH_KEY}')"
                            class="px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition" style="background: #FF3B30; color: #fff;">
                            <i class="fa-solid fa-file-pdf"></i> PDF
                        </button>
                        <button onclick="event.stopPropagation();downloadSeksiExcel('${POK_UTUH_KEY}')"
                            class="px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition" style="background: #34C759; color: #fff;">
                            <i class="fa-solid fa-file-excel"></i> Excel
                        </button>
                    </div>
                </div>
            </td>
        </tr>`;
            html += columnSubHeaderRow();
            html += items.map(i => pokRenderRow(i, seksi, items)).join('');
            return;
        }
        const isOpen = window.expandedSeksi.has(seksi);
        html += groupHeaderRow(seksi, items.length, isOpen);

        if (isOpen) {
            html += columnSubHeaderRow();
            html += items.map(i => pokRenderRow(i, seksi, items)).join('');
        }
    });

    tbody.innerHTML = html;
}

function searchPok() {
    const keyword = document.getElementById("searchPok").value.trim().toLowerCase();

    if (keyword === "") {
        window.searchResults = [];
        window.selectedKode = "";
        renderPok();
        return;
    }

    window.searchResults = window.rawPokData.filter(r =>
        String(r.kode).split('.').length >= 3 && // <3 segmen tidak ditampilkan, jangan ikut dicari
        (String(r.kode).toLowerCase().includes(keyword) || String(r.uraian).toLowerCase().includes(keyword))
    );

    if (window.searchResults.length > 0) {
        window.selectedKode = window.searchResults[0].kode;
        const seksi = pokSeksiKey(window.searchResults[0]);

        const parentCode = pokFindAnchorForCode(String(window.selectedKode), seksi);
        window.expandedCodes.add(seksi + '::' + parentCode);
        window.expandedSeksi.add(seksi); // buka grup Seksi terkait

        renderPok();

        setTimeout(() => {
            const el = document.querySelector(`tr[data-kode="${window.selectedKode}"][data-seksi="${seksi}"]`);
            if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 100);
    }
}

function gotoSearchResult() {
    const item = window.searchResults[window.searchIndex];
    if (!item) return;

    const kode = String(item.kode);
    const seksi = pokSeksiKey(item);
    window.selectedKode = kode;

    const parentCode = pokFindAnchorForCode(kode, seksi);
    if (parentCode !== kode) {
        window.expandedCodes.clear();
        window.expandedCodes.add(seksi + '::' + parentCode);
    }
    window.expandedSeksi.add(seksi); // buka grup Seksi terkait

    renderPok();

    setTimeout(() => {
        document.querySelector(`[data-kode="${kode}"][data-seksi="${seksi}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
}

// Daftar item POK milik 1 Seksi tertentu (dedup per kode), dipakai buat
// nentuin "akar relatif" (lihat komentar isParent di pokRenderRow).
function pokGroupItemsForSeksi(seksi) {
    const uniqueMap = new Map();
    (window.rawPokData || []).forEach(item => {
        const s = item.bidang || 'Lainnya';
        if (!(window.pokUtuh && seksi === POK_UTUH_KEY) && s !== seksi) return;
        if (String(item.kode).split('.').length < 3) return; // <3 segmen tidak ditampilkan
        uniqueMap.set(String(item.kode), item);
    });
    return Array.from(uniqueMap.values());
}

// Apakah kode ini "akar" (tidak punya leluhur lain) DI DALAM Seksi tsb.
function pokIsAnchorCode(kode, seksi) {
    const items = pokGroupItemsForSeksi(seksi);
    return !items.some(other => String(other.kode) !== kode && kode.startsWith(String(other.kode) + '.'));
}

// Cari leluhur "akar" TERDEKAT dari sebuah kode di dalam Seksi tsb (leluhur
// terpendek yg ada di data & termasuk akar) -- dipakai search/goto supaya
// auto-expand ke titik yg benar, bukan asumsi selalu 2 segmen pertama.
function pokFindAnchorForCode(kode, seksi) {
    const items = pokGroupItemsForSeksi(seksi);
    const candidates = items.filter(it => kode === String(it.kode) || kode.startsWith(String(it.kode) + '.'));
    if (candidates.length === 0) return kode;
    candidates.sort((a, b) => String(a.kode).length - String(b.kode).length);
    return String(candidates[0].kode);
}

function toggleExpand(code, seksi) {
    code = String(code);
    if (!pokIsAnchorCode(code, seksi)) return; // cuma baris akar (relatif per-Seksi) yg bisa di-toggle

    const key = seksi + '::' + code;
    const wasOpen = window.expandedCodes.has(key);

    // Accordion per Seksi: tutup dulu semua kode yang sedang terbuka di Seksi yang sama,
    // supaya expand di satu Seksi tidak ikut membuka kode yang sama di Seksi lain.
    if (window.pokUtuh) {
        // Mode utuh: tiap akar dibuka/ditutup sendiri-sendiri (tanpa accordion).
        if (wasOpen) window.expandedCodes.delete(key); else window.expandedCodes.add(key);
        renderPok();
        return;
    }
    Array.from(window.expandedCodes).forEach(k => {
        if (k.startsWith(seksi + '::')) window.expandedCodes.delete(k);
    });

    if (!wasOpen) {
        window.expandedCodes.add(key);
    }

    renderPok();
}

function toggleExpandAll() {
    const btn = document.getElementById("toggleExpandBtn");
    
    if (window.pokUtuh) {
        const anchors = pokAnchorKodeUtuh();
        const semuaTerbuka = anchors.every(c => window.expandedCodes.has(POK_UTUH_KEY + '::' + c));
        window.expandedCodes.clear();
        if (!semuaTerbuka) anchors.forEach(c => window.expandedCodes.add(POK_UTUH_KEY + '::' + c));
        btn.innerHTML = semuaTerbuka ? '<i class="fa-solid fa-expand"></i> Expand All' : '<i class="fa-solid fa-compress"></i> Collapse All';
        renderPok();
        return;
    }
    if (window.expandedCodes.size === 0) {
        // Expand all - tambah semua kode AKAR (relatif per-Seksi, lihat
        // pokIsAnchorCode) & buka semua grup Seksi.
        const uniqueMap = new Map();
        window.rawPokData.forEach(item => {
            uniqueMap.set(String(item.kode) + '|' + (item.bidang || ''), item);
        });
        const uniqueData = Array.from(uniqueMap.values()).filter(item => String(item.kode).split('.').length >= 3);

        const bySeksi = new Map();
        uniqueData.forEach(item => {
            const seksi = item.bidang || 'Lainnya';
            if (!bySeksi.has(seksi)) bySeksi.set(seksi, []);
            bySeksi.get(seksi).push(item);
        });

        bySeksi.forEach((items, seksi) => {
            items.forEach(item => {
                const code = String(item.kode);
                const isAnchor = !items.some(other => String(other.kode) !== code && code.startsWith(String(other.kode) + '.'));
                if (isAnchor) window.expandedCodes.add(seksi + '::' + code);
            });
            window.expandedSeksi.add(seksi);
        });

        btn.innerHTML = '<i class="fa-solid fa-compress"></i> Collapse All';
    } else {
        // Collapse all
        window.expandedCodes.clear();
        window.expandedSeksi.clear();
        btn.innerHTML = '<i class="fa-solid fa-expand"></i> Expand All';
    }
    
    renderPok();
}

// Menyisipkan toggle "Perbantuan" di sebelah kanan field ID Usulan, dalam
// row yang sama. Dibuat lewat JS (bukan HTML statis) supaya tidak perlu
// mengubah markup halaman POK secara manual. Idempotent: hanya disisipkan
// sekali walau openRekamModal dipanggil berkali-kali.
//
// Catatan: toggle sengaja tidak pakai class Tailwind "peer-checked:..." karena
// class itu bisa hilang saat CSS Tailwind di-build/purge (tidak ke-detect
// karena disisipkan lewat JS, bukan ada di markup HTML asli) sehingga
// animasinya tidak jalan. Sebagai gantinya, warna & posisi knob diatur
// langsung lewat JS supaya selalu bergerak.
function ensurePerbantuanToggle() {
    if (document.getElementById('perbantuanToggle')) return;

    const idUsulanInput = document.getElementById('idUsulan');
    if (!idUsulanInput) return;

    const idUsulanContainer = idUsulanInput.closest('div') || idUsulanInput.parentElement;
    if (!idUsulanContainer || !idUsulanContainer.parentElement) return;

    // Bungkus container ID Usulan bersama toggle baru dalam satu row (grid 2 kolom).
    // items-start supaya label "Perbantuan" sejajar tingginya dengan label "ID Usulan".
    const rowWrapper = document.createElement('div');
    rowWrapper.className = 'grid grid-cols-2 gap-3 items-start';

    idUsulanContainer.parentElement.insertBefore(rowWrapper, idUsulanContainer);
    rowWrapper.appendChild(idUsulanContainer);

    const toggleContainer = document.createElement('div');
    toggleContainer.innerHTML = `
        <label class="ios-label block mb-1">Perbantuan</label>
        <button type="button" id="perbantuanToggle" data-on="0" aria-pressed="false"
            class="relative w-11 h-6 rounded-full ios-toggle-off" style="transition: background-color .2s ease;">
            <span id="perbantuanToggleKnob"
                class="absolute top-0.5 left-0.5 bg-white w-5 h-5 rounded-full shadow"
                style="transition: transform .2s ease; transform: translateX(0);"></span>
        </button>
    `;
    rowWrapper.appendChild(toggleContainer);

    toggleContainer.querySelector('#perbantuanToggle').addEventListener('click', function () {
        setPerbantuanToggle(this.dataset.on !== '1');
    });
}

function setPerbantuanToggle(on) {
    const btn = document.getElementById('perbantuanToggle');
    const knob = document.getElementById('perbantuanToggleKnob');
    if (!btn || !knob) return;

    btn.dataset.on = on ? '1' : '0';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');

    if (on) {
        btn.classList.remove('ios-toggle-off');
        btn.classList.add('ios-toggle-on');
        knob.style.transform = 'translateX(20px)';
    } else {
        btn.classList.remove('ios-toggle-on');
        btn.classList.add('ios-toggle-off');
        knob.style.transform = 'translateX(0)';
    }
}

function resetPerbantuanToggle() {
    if (!document.getElementById('perbantuanToggle')) return;
    setPerbantuanToggle(false); // default off (0)
}

function openRekamModal(idx) {
    const data = window.rawPokData[idx];

    document.getElementById("rekamModal").classList.remove("hidden");
    document.getElementById("rekamModal").classList.add("flex");

    document.getElementById("idUsulan").value = generateIdUsulan();
    document.getElementById("mak").value = data.kode;
    document.getElementById("uraianMak").value = data.uraian;
    document.getElementById("pagu").value = Number(data.pagu).toLocaleString();
    document.getElementById("blokir").value = Number(data.blokir).toLocaleString();
    document.getElementById("realisasi").value = Number(data.realisasi).toLocaleString();
    document.getElementById("sisa").value = Number(data.sisa).toLocaleString();

    document.getElementById("estimasiBiaya").value = "";
    document.getElementById("statusDana").value = "Dana Tersedia";
    document.getElementById("statusDana").className = "w-full rounded-xl border border-slate-300 px-4 py-2.5 transition";

    ensurePerbantuanToggle();
    resetPerbantuanToggle();

    fetchLokasiData();
}

function closeRekamModal() {
    document.getElementById("rekamModal").classList.replace("flex", "hidden");

    document.getElementById("uraianKegiatan").value = "";
    document.getElementById("estimasiBiaya").value = "";
    document.getElementById("inputTujuan").value = "";
    resetPerbantuanToggle();

    const statusEl = document.getElementById("statusDana");
    statusEl.value = "Dana Tersedia";
    statusEl.className = "w-full rounded-xl border border-slate-300 px-4 py-2.5 transition";
}

async function fetchLokasiData() {
    const datalist = document.getElementById('listTujuan');
    if (datalist && datalist.children.length > 0) return;

    try {
        // Pakai cache dari loadPokData kalau sudah ada (dimuat sekali pas halaman
        // POK dibuka) — hindari baca ulang tabel kegiatan dari nol.
        await waitSupabaseAuthReady();
        let rows = window.kegiatanRowsCache;
        if (!rows) {
            rows = await sbFetchAll('kegiatan');
            window.kegiatanRowsCache = rows;
        }

        const set = new Set();
        rows.forEach(d => {
            const t = String(d.tujuan || '').trim();
            if (t) set.add(t);
        });
        const data = Array.from(set).sort();

        if (datalist) {
            datalist.innerHTML = data.map(item => `<option value="${item}">`).join('');
            console.log("Data lokasi berhasil dimuat:", data.length, "item");
        }
    } catch (e) {
        console.error("Gagal memuat data lokasi:", e);
        const errorMsg = e.name === 'AbortError' 
            ? 'Timeout saat load lokasi (>30 detik)'
            : e.message || 'Gagal memuat data lokasi';
        console.warn(`⚠️ ${errorMsg}`);
    }
}

function cekKecukupanDana() {
    const sisaStr = document.getElementById("sisa").value.replace(/,/g, '');
    const estimasiStr = document.getElementById("estimasiBiaya").value.replace(/\./g, '');

    const sisa = parseFloat(sisaStr) || 0;
    const estimasi = parseFloat(estimasiStr) || 0;
    const statusEl = document.getElementById("statusDana");

    if (estimasi > sisa) {
        statusEl.value = "Dana Tidak Cukup";
        statusEl.className = "ios-field font-semibold transition"; statusEl.style.background = "rgba(255,59,48,0.1)"; statusEl.style.color = "#FF3B30";
    } else if (estimasi === 0) {
        statusEl.value = "Dana Tersedia";
        statusEl.className = "w-full rounded-xl border border-slate-300 px-4 py-2.5 transition";
    } else {
        statusEl.value = "Dana Tersedia";
        statusEl.className = "ios-field font-semibold transition"; statusEl.style.background = "rgba(52,199,89,0.12)"; statusEl.style.color = "#248A3D";
    }
}

async function simpanData() {
    const btn = document.getElementById("btnSimpan");
    const namaUser = localStorage.getItem('nama') || "Guest";
    const scrollPos = document.querySelector('.overflow-y-auto')?.scrollTop;

    const idKegiatan = document.getElementById("idUsulan").value;

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> Menyimpan...';

    try {
        // Tulis LANGSUNG ke Supabase (tabel 'kegiatan') — bukan lagi lewat GAS.
        // Struktur field mengikuti pola simpanKegiatan yg lama (kolom D/G-L kosong,
        // status selalu "Rekam Data" utk kegiatan baru).
        await waitSupabaseAuthReady();
        const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktif = await getTahunAktif();
        const { error } = await sb.from('kegiatan').insert({
            id: idKegiatan,
            mak: document.getElementById("mak").value,
            uraian: document.getElementById("uraianKegiatan").value,
            pelaksana: '',
            tujuan: document.getElementById("inputTujuan").value,
            tgl_st: normDate(document.getElementById("tglSt").value),
            tgl_mulai: null,
            tgl_selesai: null,
            tgl_lpt: null,
            tgl_bayar: null,
            jumlah: Number(document.getElementById("estimasiBiaya").value.replace(/\./g, '')) || 0,
            user: namaUser,
            status: 'Rekam Data',
            tgl_sp2d: null,
            nomor_spm: '',
            dokumen_link: '',
            spby_link: '',
            tgl_rekam: normDate(new Date().toISOString().split('T')[0]),
            perbantuan: document.getElementById("perbantuanToggle")?.dataset.on === '1',
            kantor_id: kantorAktif,
            tahun: tahunAktif
        });
        if (error) throw new Error(error.message);

        closeRekamModal();
        showToast("Simpan kegiatan berhasil!");
        await loadPokData();
        setTimeout(() => {
            const scrollEl = document.querySelector('.overflow-y-auto');
            if (scrollEl) scrollEl.scrollTop = scrollPos;
        }, 100);
    } catch (e) {
        console.error(e);
        alert("Error koneksi ke server: " + (e.message || e));
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-2"></i> Simpan';
    }
}

async function openDetilModal(mak) {
    document.getElementById("detilModal").classList.replace("hidden", "flex");
    document.getElementById("detilTitle").innerHTML = `<i class="fa-solid fa-list-check"></i> Detil MAK: ${mak}`;

    const tbody = document.getElementById("detil-tbody");
    tbody.innerHTML = `<div class="flex justify-center items-center p-4 w-full"><i class="fa-solid fa-spinner fa-spin mr-2" style="color: var(--ios-blue);"></i><span style="color: var(--label-secondary);">Memuat...</span></div>`;

    try {
        // window.kegiatanRowsCache berisi SEMUA baris mentah lintas kantor+tahun
        // (dipakai bareng halaman lain yg butuh lintas-kantor, mis. Perjadinku).
        // WAJIB difilter kantor+tahun aktif DI SINI dulu -- popup Detil MAK ini
        // BUKAN tampilan personal, harus konsisten sama konteks POK yang sedang
        // dibuka (superadmin: semua kantor, tahun tetap dibatasi tahun aktif).
        await waitSupabaseAuthReady();
        let rawRows = window.kegiatanRowsCache;
        if (!rawRows) {
            rawRows = await sbFetchAll('kegiatan');
            window.kegiatanRowsCache = rawRows;
        }

        const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktif = await getTahunAktif();
        const isSuperadminView = false; // data SELALU mengikuti satker terpilih (superadmin di Kanwil tidak melihat data KPKNL)
        const rows = rawRows.filter(d =>
            Number(d.tahun) === tahunAktif && (isSuperadminView || d.kantor_id === kantorAktif)
        );

        const result = rows
            .filter(d => String(d.mak || '').trim() === String(mak || '').trim())
            .map(d => ({
                idKegiatan: d.id,
                mak: d.mak || '',
                uraian: d.uraian || '',
                pelaksana_kegiatan: d.pelaksana || '',
                tujuan: d.tujuan || '',
                tglSt: d.tgl_st || '',
                estimasi: d.jumlah || 0,
                userLogin: d.user || '',
                status: d.status || '',
                nomorSPM: d.nomor_spm || '',
                tglSp2d: d.tgl_sp2d || '',
                perbantuan: d.perbantuan || false
            }));

        window.detilKegiatanData = result;
        window.detilFilterSp2d = 'semua';
        const cari = document.getElementById('cariDetil'); if (cari) cari.value = '';
        renderDetilSp2d(result);
        renderDetilTable(result);
    } catch (e) {
        console.error("Fetch Error:", e);
        const errorMsg = e.name === 'AbortError' 
            ? 'Timeout: Server tidak merespons (>30 detik)'
            : e.message || 'Gagal koneksi ke server';
        tbody.innerHTML = `<div class="p-4 text-center text-red-500">❌ ${errorMsg}</div>`;
    }
}

// Ringkasan nilai yang sudah / belum SP2D (untuk dicocokkan dengan SAKTI)
function renderDetilSp2d(data) {
    const box = document.getElementById('detil-sp2d');
    if (!box) return;
    const sudah = data.filter(i => i.tglSp2d);
    const belum = data.filter(i => !i.tglSp2d);
    const jml = a => a.reduce((t, i) => t + (Number(i.estimasi) || 0), 0);
    const aktif = window.detilFilterSp2d || 'semua';
    const kartu = (kunci, judul, arr, warna, bg) => `<button type="button" onclick="setDetilFilterSp2d('${kunci}')" class="rounded-xl p-3 text-left w-full" style="background:${bg};cursor:pointer;border:none;${aktif === kunci && kunci !== 'semua' ? `box-shadow:0 0 0 2px ${warna};` : ''}" title="${kunci === 'semua' ? 'Tampilkan semua kegiatan' : 'Klik untuk menampilkan hanya ' + judul.toLowerCase() + '; klik lagi untuk semua'}">
        <div class="text-[11px]" style="color:var(--label-secondary);">${judul}${aktif === kunci && kunci !== 'semua' ? ' &middot; ditampilkan' : ''}</div>
        <div class="text-lg font-bold" style="color:${warna};">${jml(arr).toLocaleString('id-ID')}</div>
        <div class="text-[11px]" style="color:var(--label-secondary);">${arr.length} kegiatan</div></button>`;
    box.innerHTML = kartu('sudah', 'Sudah SP2D', sudah, '#248A3D', 'var(--ios-green-tint)')
        + kartu('belum', 'Belum SP2D', belum, '#C77400', 'var(--ios-amber-tint)')
        + kartu('semua', 'Total kegiatan', data, 'var(--label)', 'var(--sidebar-bg)');
}

// Klik kartu Sudah/Belum SP2D = saring daftar; klik lagi (atau kartu Total) = tampilkan semua.
function setDetilFilterSp2d(kunci) {
    window.detilFilterSp2d = (kunci === 'semua' || window.detilFilterSp2d === kunci) ? 'semua' : kunci;
    renderDetilSp2d(window.detilKegiatanData || []);
    filterDetil();
}

function renderDetilTable(data) {
    const tbody = document.getElementById("detil-tbody");

    if (!Array.isArray(data) || data.length === 0) {
        tbody.innerHTML = `<div class="flex justify-center items-center p-4 w-full"><span style="color: var(--ios-red);">Tidak ada data.</span></div>`;
        return;
    }

    tbody.innerHTML = data.map(i => {
        const sStyle = i.status === 'Rekam Data' ? 'background: rgba(255,45,133,0.12); color: #D6005C;' :
            i.status === 'Terlaksana' ? 'background: var(--field-bg); color: var(--label);' :
            i.status === 'LPT' ? 'background: var(--ios-amber-tint); color: #C77400;' :
            i.status === 'Terbayar' ? 'background: var(--ios-green-tint); color: #248A3D;' : 'background: var(--ios-blue-tint); color: var(--ios-blue);';

        return `
            <div class="flex p-3 items-center text-xs transition" style="border-bottom: 1px solid var(--divider);" onmouseover="this.style.background='var(--sidebar-bg)'" onmouseout="this.style.background=''">
                <div class="w-[30%] pr-2 whitespace-normal break-words">${i.uraian || '-'}</div>
                <div class="w-[12%] truncate pr-2 whitespace-normal break-words">${i.pelaksana_kegiatan || 'Belum Ada'}</div>
                <div class="w-[18%] truncate pr-2">${i.tujuan || '-'}</div>
                <div class="w-[10%]">${i.tglSt ? new Date(i.tglSt).toISOString().split('T')[0] : '-'}</div>
                <div class="w-[12%] text-right pr-2">${Number(i.estimasi || 0).toLocaleString()}</div>
                <div class="w-[10%] flex justify-center">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold" style="${sStyle}">${i.status || '-'}</span>
                </div>
                <div class="w-[8%] flex justify-center gap-2">
                    <button onclick="showDetilKegiatanInfo('${i.idKegiatan}')" style="color: var(--label-secondary);" title="Detil">
                        <i class="fa-solid fa-circle-info"></i>
                    </button>
                    ${i.status === 'Rekam Data' ? `
                        <button onclick="openPelaksanaModal('${i.idKegiatan}')" style="color: var(--ios-blue); font-weight:700;" title="Update Pelaksana">
                            <i class="fa-solid fa-users"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function pokOpenOverlay(innerHtml, widthClass) {
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 bg-black/40 flex items-center justify-center z-[9999] p-4';

    const popup = document.createElement('div');
    popup.className = `bg-white rounded-2xl shadow-xl w-full ${widthClass || 'max-w-md'} p-6 flex flex-col gap-3 max-h-[90vh] overflow-y-auto`;
    popup.innerHTML = innerHtml;

    overlay.appendChild(popup);
    document.body.appendChild(overlay);
    return { overlay, popup };
}

function showDetilKegiatanInfo(idKegiatan) {
    const data = window.detilKegiatanData.find(d => d.idKegiatan === idKegiatan);
    if (!data) {
        alert('Data detil tidak ditemukan.');
        return;
    }

    const formatDate = (v) => {
        if (!v) return '-';
        const d = new Date(v);
        if (isNaN(d.getTime())) return String(v);
        return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
    };

    const baris = (label, value) => `
        <div class="flex justify-between items-start gap-4 py-2 border-b border-slate-100 text-sm">
            <span style="color: var(--label-secondary); white-space:nowrap;">${label}</span>
            <span style="color: var(--label); font-weight:600; text-align:right; word-break:break-word;">${(value === undefined || value === null || value === '') ? '-' : value}</span>
        </div>`;

    const { overlay, popup } = pokOpenOverlay(`
        <h3 class="text-center text-[16px] font-semibold mb-1" style="color: var(--label);">Detil Kegiatan #${data.idKegiatan ?? ''}</h3>
        <div class="flex flex-col">
            ${baris('ID Kegiatan', data.idKegiatan)}
            ${baris('MAK', data.mak)}
            ${baris('Uraian / No ST', data.uraian)}
            ${baris('Pelaksana Tugas', data.pelaksana_kegiatan)}
            ${baris('Tujuan', data.tujuan)}
            ${baris('Tgl ST', formatDate(data.tglSt))}
            ${baris('Jumlah', 'Rp ' + Number(data.estimasi || 0).toLocaleString('id-ID'))}
            ${baris('User', data.userLogin)}
            ${baris('Status', data.status)}
            ${baris('Nomor SPM', data.nomorSPM)}
        </div>
        <div class="flex justify-end mt-2">
            <button id="pok-detilInfoClose" class="btn-ios-secondary px-4 py-2 text-sm">Tutup</button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#pok-detilInfoClose').onclick = () => overlay.remove();
}

function filterDetil() {
    const keyword = document.getElementById("cariDetil").value.toLowerCase();
    const f = window.detilFilterSp2d || 'semua';
    renderDetilTable((window.detilKegiatanData || []).filter(i =>
        (i.uraian || '').toLowerCase().includes(keyword) &&
        (f === 'semua' || (f === 'sudah' ? !!i.tglSp2d : !i.tglSp2d))
    ));
}

// ========================================
// PELAKSANA KEGIATAN MODAL FUNCTIONS
// ========================================

window.pelaksanaTableData = []; // Store tabel pelaksana
window.pelaksanaCurrentData = {}; // Store data kegiatan yang dibuka

// Menyisipkan indikator toggle "Perbantuan" (disabled/read-only) di samping
// field Tgl ST/ND pada popup Pelaksana Kegiatan. Nilainya mengikuti kolom S
// sheet Data_Kegiatan_2026 (1=on, 0=off) dan TIDAK bisa diklik/diubah user —
// hanya menampilkan status apa adanya, lalu dikirim balik utuh saat Simpan.
function ensurePelaksanaPerbantuanIndicator() {
    if (document.getElementById('pelaksanaPerbantuanToggle')) return;

    const tglStInput = document.getElementById('pelaksanaTglSt');
    if (!tglStInput) return;

    const tglStContainer = tglStInput.closest('div') || tglStInput.parentElement;
    if (!tglStContainer || !tglStContainer.parentElement) return;

    const rowWrapper = document.createElement('div');
    rowWrapper.className = 'grid grid-cols-2 gap-3 items-start';

    tglStContainer.parentElement.insertBefore(rowWrapper, tglStContainer);
    rowWrapper.appendChild(tglStContainer);

    const toggleContainer = document.createElement('div');
    toggleContainer.innerHTML = `
        <label class="ios-label block mb-1">Perbantuan</label>
        <button type="button" id="pelaksanaPerbantuanToggle" data-on="0" disabled aria-pressed="false"
            class="relative w-11 h-6 rounded-full ios-toggle-off opacity-60 cursor-not-allowed" style="transition: background-color .2s ease;">
            <span id="pelaksanaPerbantuanToggleKnob"
                class="absolute top-0.5 left-0.5 bg-white w-5 h-5 rounded-full shadow"
                style="transition: transform .2s ease; transform: translateX(0);"></span>
        </button>
    `;
    rowWrapper.appendChild(toggleContainer);
}

function setPelaksanaPerbantuanIndicator(on) {
    const btn = document.getElementById('pelaksanaPerbantuanToggle');
    const knob = document.getElementById('pelaksanaPerbantuanToggleKnob');
    if (!btn || !knob) return;

    btn.dataset.on = on ? '1' : '0';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');

    if (on) {
        btn.classList.remove('ios-toggle-off');
        btn.classList.add('ios-toggle-on');
        knob.style.transform = 'translateX(20px)';
    } else {
        btn.classList.remove('ios-toggle-on');
        btn.classList.add('ios-toggle-off');
        knob.style.transform = 'translateX(0)';
    }
}

async function openPelaksanaModal(idKegiatan) {
    // Cari data di detilKegiatanData berdasarkan idKegiatan
    const data = window.detilKegiatanData.find(d => d.idKegiatan === idKegiatan);
    if (!data) {
        alert("Data kegiatan tidak ditemukan");
        return;
    }

    // Simpan data saat ini
    window.pelaksanaCurrentData = data;
    window.pelaksanaTableData = []; // Reset tabel

    // Tampilkan modal
    document.getElementById("pelaksanaModal").classList.replace("hidden", "flex");

    // Populate form fields (readonly)
    document.getElementById("pelaksanaKodeKegiatan").innerText = data.idKegiatan;
    document.getElementById("pelaksanaMak").value = data.mak || '';
    document.getElementById("pelaksanaUraian").value = data.uraian || '';
    document.getElementById("pelaksanaTujuan").value = data.tujuan || '';
    document.getElementById("pelaksanaUser").value = data.userLogin || localStorage.getItem('nama') || '';
    document.getElementById("pelaksanaTglSt").value = data.tglSt ? new Date(data.tglSt).toISOString().split('T')[0] : '';

    ensurePelaksanaPerbantuanIndicator();
    setPelaksanaPerbantuanIndicator(String(data.perbantuan) === '1');

    // Clear input & render tabel
    document.getElementById("inputPelaksana").value = '';
    renderPelaksanaTable();

    // Load ref pegawai untuk datalist
    await loadRefPegawai();
}

function closePelaksanaModal() {
    document.getElementById("pelaksanaModal").classList.replace("flex", "hidden");
    window.pelaksanaTableData = [];
    window.pelaksanaCurrentData = {};
}

async function loadRefPegawai() {
    try {
        const datalist = document.getElementById('listPelaksana');
        if (!datalist) return;

        // Sama seperti fetchLokasiData: pakai cache kalau sudah ada.
        await waitSupabaseAuthReady();
        let rows = window.kegiatanRowsCache;
        if (!rows) {
            rows = await sbFetchAll('kegiatan');
            window.kegiatanRowsCache = rows;
        }

        const set = new Set();
        rows.forEach(d => {
            const p = String(d.pelaksana || '').trim();
            if (p) set.add(p);
        });
        const data = Array.from(set).sort();

        datalist.innerHTML = data.map(item => `<option value="${item}">`).join('');
        console.log("Ref pegawai dimuat:", data.length, "orang");
    } catch (e) {
        console.error("Gagal load ref pegawai:", e);
    }
}

function submitPelaksana() {
    const input = document.getElementById("inputPelaksana");
    const nama = input.value.trim();

    if (!nama) {
        alert("Nama pelaksana harus diisi");
        return;
    }

    // Tambah ke tabel data
    window.pelaksanaTableData.push({
        nama: nama,
        tglMulai: '',
        tglSelesai: '',
        jumlah: ''
    });

    // Clear input & render
    input.value = '';
    renderPelaksanaTable();
}

function renderPelaksanaTable() {
    const tbody = document.getElementById("pelaksanaTableBody");

    if (window.pelaksanaTableData.length === 0) {
        tbody.innerHTML = `<div class="p-4 text-center text-xs" style="color: var(--label-secondary);">Belum ada data pelaksana</div>`;
        return;
    }

    tbody.innerHTML = window.pelaksanaTableData.map((row, idx) => `
        <div class="flex p-3 items-center text-xs transition" style="border-bottom: 1px solid var(--divider);" onmouseover="this.style.background='var(--sidebar-bg)'" onmouseout="this.style.background=''">
            <div class="w-[30%] font-medium">${row.nama}</div>
            <div class="w-[20%]">
                <input type="date" value="${row.tglMulai}" 
                       onchange="updatePelaksanaField(${idx}, 'tglMulai', this.value)"
                       class="w-full border border-slate-300 rounded px-2 py-1 text-xs">
            </div>
            <div class="w-[20%]">
                <input type="date" value="${row.tglSelesai}" 
                       onchange="updatePelaksanaField(${idx}, 'tglSelesai', this.value)"
                       class="w-full border border-slate-300 rounded px-2 py-1 text-xs">
            </div>
            <div class="w-[15%]">
                <input type="number" value="${row.jumlah}" placeholder="0"
                       onchange="updatePelaksanaField(${idx}, 'jumlah', this.value)"
                       class="w-full border border-slate-300 rounded px-2 py-1 text-xs">
            </div>
            <div class="w-[15%] text-center">
                <button onclick="deletePelaksanaRow(${idx})" class="text-red-600 hover:text-red-800">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        </div>
    `).join('');
}

function updatePelaksanaField(idx, field, value) {
    if (window.pelaksanaTableData[idx]) {
        window.pelaksanaTableData[idx][field] = value;
    }
}

function deletePelaksanaRow(idx) {
    window.pelaksanaTableData.splice(idx, 1);
    renderPelaksanaTable();
}

async function simpanPelaksana() {
    if (window.pelaksanaTableData.length === 0) {
        alert("Tambahkan minimal 1 pelaksana");
        return;
    }

    const btn = document.getElementById("btnSimpanPelaksana");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> Menyimpan...';

    try {
        // Simpan scroll position POK
        const appContainer = document.getElementById('app');
        const scrollPos = appContainer ? appContainer.scrollTop : 0;

        const idLama = window.pelaksanaCurrentData.idKegiatan;
        const mak = window.pelaksanaCurrentData.mak;
        const uraian = window.pelaksanaCurrentData.uraian;
        const tujuan = window.pelaksanaCurrentData.tujuan;
        const tglSt = window.pelaksanaCurrentData.tglSt;
        const namaUser = localStorage.getItem('nama') || "Guest";
        const todayStr = new Date().toISOString().split('T')[0];
        const isPerbantuan = document.getElementById('pelaksanaPerbantuanToggle')?.dataset.on === '1';

        // Tulis LANGSUNG ke Supabase: hapus baris kegiatan lama, buat 1 baris
        // baru per pelaksana (sama persis pola yg dipakai kegiatan.js).
        // kgGenerateRandomId & kgComputeStatus masih dari firebase-config.js
        // (helper generik, tidak spesifik-Firebase, tetap dipakai bersama).
        await waitSupabaseAuthReady();

        // Pertahankan kantor_id/tahun dari baris ASLI (bukan sesi aktif) --
        // penting utk superadmin yg bisa lihat lintas kantor, biar baris
        // pengganti tidak nyasar pindah kepemilikan ke kantor sesi superadmin.
        const rowLama = (window.kegiatanRowsCache || []).find(r => String(r.id) === String(idLama));
        const kantorAktifFallback = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktifFallback = await getTahunAktif();
        const kantorAsli = rowLama ? (rowLama.kantor_id || kantorAktifFallback) : kantorAktifFallback;
        const tahunAsli = rowLama ? (rowLama.tahun || tahunAktifFallback) : tahunAktifFallback;

        const { error: delError } = await sb.from('kegiatan').delete().eq('id', idLama);
        if (delError) throw new Error(delError.message);

        const rowsBaru = window.pelaksanaTableData.map(p => {
            const status = kgComputeStatus(p.tglMulai, '', '', '');
            return {
                id: kgGenerateRandomId(10),
                mak, uraian, pelaksana: p.nama, tujuan,
                tgl_st: normDate(tglSt), tgl_mulai: normDate(p.tglMulai), tgl_selesai: normDate(p.tglSelesai),
                tgl_lpt: null, tgl_bayar: null, jumlah: Number(p.jumlah) || 0,
                user: namaUser, status, tgl_sp2d: null, nomor_spm: '',
                dokumen_link: '', spby_link: '', tgl_rekam: normDate(todayStr),
                perbantuan: isPerbantuan,
                kantor_id: kantorAsli, tahun: tahunAsli
            };
        });

        const { error: insError } = await sb.from('kegiatan').insert(rowsBaru);
        if (insError) throw new Error(insError.message);

        // Close modals (silent, no toast)
        closePelaksanaModal();
        document.getElementById("detilModal").classList.replace("flex", "hidden");

        // Refresh POK data & restore scroll position
        await loadPokData();

        // Restore scroll position
        setTimeout(() => {
            if (appContainer) {
                appContainer.scrollTop = scrollPos;
            }
        }, 50);
    } catch (e) {
        console.error("Save Error:", e);
        alert("Error koneksi: " + (e.message || "Tidak diketahui"));
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-2"></i> Simpan';
    }
}

// ==========================================================================
// EXPORT PDF & EXCEL PER SEKSI
// ==========================================================================

function loadExternalScript(src) {
    return new Promise((resolve, reject) => {
        if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
        const script = document.createElement('script');
        script.src = src;
        script.dataset.src = src;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Gagal memuat library: ' + src));
        document.head.appendChild(script);
    });
}

async function ensureExcelLib() {
    if (window.XLSX) return;
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
}

async function ensurePdfLibs() {
    if (!(window.jspdf && window.jspdf.jsPDF)) {
        await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    }
    // autoTable perlu jsPDF sudah tersedia lebih dulu
    const hasAutoTable = window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable;
    if (!hasAutoTable) {
        await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    }
}

// Ambil data unik (sudah dedup kode+bidang) untuk 1 seksi tertentu
function getSeksiExportData(seksi) {
    if (seksi === POK_UTUH_KEY) {
        // POK Utuh: seluruh baris, 1 per kode, urut kode.
        const perKode = new Map();
        (window.rawPokData || []).forEach(item => {
            if (String(item.kode).split('.').length < 3) return;
            if (!perKode.has(String(item.kode))) perKode.set(String(item.kode), item);
        });
        return Array.from(perKode.values()).sort(pokKodeUrut);
    }
    const uniqueMap = new Map();
    (window.rawPokData || []).forEach(item => {
        uniqueMap.set(String(item.kode) + '|' + (item.bidang || ''), item);
    });
    const uniqueData = Array.from(uniqueMap.values()).filter(item => String(item.kode).split('.').length >= 3);
    return uniqueData
        .filter(item => (item.bidang || 'Lainnya') === seksi)
        .sort((a, b) => pokUrutProgram(a, b) || String(a.kode).localeCompare(String(b.kode)));
}

function toggleDownloadBtnLoading(btnEl, loading, originalHtml) {
    if (!btnEl) return;
    if (loading) {
        btnEl.dataset.originalHtml = originalHtml;
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    } else {
        btnEl.disabled = false;
        btnEl.innerHTML = btnEl.dataset.originalHtml || originalHtml;
    }
}

async function downloadSeksiExcel(seksi) {
    const btn = event ? event.currentTarget : null;
    const originalHtml = '<i class="fa-solid fa-file-excel"></i> Excel';
    try {
        toggleDownloadBtnLoading(btn, true, originalHtml);
        await ensureExcelLib();

        const items = getSeksiExportData(seksi);
        if (items.length === 0) {
            alert('Tidak ada data untuk ' + (seksi === POK_UTUH_KEY ? 'POK' : 'seksi ' + seksi));
            return;
        }

        const rows = items.map(i => ({
            'Kode': i.kode,
            'Uraian': i.uraian,
            'Pagu': Number(i.pagu || 0),
            'Blokir': Number(i.blokir || 0),
            'Realisasi': Number(i.realisasi || 0),
            'Sisa': Number(i.sisa || 0),
            'Sumber Dana': i.sumber || '-'
        }));

        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = [
            { wch: 32 }, { wch: 55 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 12 }
        ];

        const wb = XLSX.utils.book_new();
        const sheetName = String(seksi === POK_UTUH_KEY ? 'POK Utuh' : seksi).replace(/[\\/?*[\]:]/g, '').substring(0, 31) || 'POK';
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        const tanggal = new Date().toISOString().split('T')[0];
        XLSX.writeFile(wb, `POK_${seksi === POK_UTUH_KEY ? 'Utuh' : seksi}_${tanggal}.xlsx`);
    } catch (e) {
        console.error('Gagal export Excel:', e);
        alert('Gagal membuat file Excel: ' + (e.message || 'Terjadi kesalahan'));
    } finally {
        toggleDownloadBtnLoading(btn, false, originalHtml);
    }
}

async function downloadSeksiPDF(seksi) {
    const btn = event ? event.currentTarget : null;
    const originalHtml = '<i class="fa-solid fa-file-pdf"></i> PDF';
    try {
        toggleDownloadBtnLoading(btn, true, originalHtml);
        await ensurePdfLibs();

        const items = getSeksiExportData(seksi);
        if (items.length === 0) {
            alert('Tidak ada data untuk seksi ' + seksi);
            return;
        }

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

        doc.setFontSize(13);
        doc.text(seksi === POK_UTUH_KEY ? 'POK - Seluruh Seksi' : `POK - Seksi ${seksi}`, 40, 32);
        doc.setFontSize(9);
        doc.setTextColor(120);
        doc.text(`Dicetak: ${new Date().toLocaleDateString('id-ID')}`, 40, 46);
        doc.setTextColor(0);

        // Tampilan sama dengan tabel POK di SiMAB (ala Kertas Kerja DIPA):
        // kode ringkas rata kanan, Sub Output miring, Akun bergaris bawah,
        // Detail menjorok + "- " berwarna menurut sumber dana (RM hijau, PNBP merah).
        const HIJAU = [22, 163, 74], MERAH = [220, 38, 38];
        const info = items.map(i => {
            const segs = String(i.kode).split('.');
            const depth = segs.length;
            const detail = depth >= 7;
            const warna = String(i.sumber || '').toUpperCase() === 'PNBP' ? MERAH : HIJAU;
            return { depth, detail, warna };
        });

        const body = items.map((i, idx) => {
            const { depth, detail } = info[idx];
            const segs = String(i.kode).split('.');
            const kodeTampil = depth <= 3 ? String(i.kode) : segs[segs.length - 1];
            const uraian = (detail ? '- ' : '') + String(i.uraian || '');
            const angka = n => Number(n || 0).toLocaleString('id-ID');
            return [kodeTampil, uraian, angka(i.pagu), angka(i.blokir), angka(i.realisasi), angka(i.sisa), i.sumber || '-'];
        });

        doc.autoTable({
            startY: 58,
            head: [['Kode', 'Program/ Kegiatan/ Output/ Sub Output/ Komponen', 'Pagu', 'Blokir', 'Realisasi', 'Sisa', 'SD/CP']],
            body,
            theme: 'plain',
            styles: {
                fontSize: 7.5,
                cellPadding: 3,
                overflow: 'linebreak',
                lineWidth: 0.5,
                lineColor: [156, 163, 175],
                textColor: 20,
                valign: 'top'
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: 20,
                fontStyle: 'bold',
                halign: 'center',
                valign: 'middle'
            },
            columnStyles: {
                0: { cellWidth: 80, halign: 'right', overflow: 'visible' },
                1: { cellWidth: 270 },
                2: { cellWidth: 70, halign: 'right' },
                3: { cellWidth: 55, halign: 'right' },
                4: { cellWidth: 70, halign: 'right' },
                5: { cellWidth: 70, halign: 'right' },
                6: { cellWidth: 40, halign: 'center' }
            },
            margin: { left: 40, right: 40 },
            didParseCell: (data) => {
                if (data.section !== 'body') return;
                const inf = info[data.row.index];
                if (!inf) return;
                if (data.column.index === 1) {
                    if (inf.depth === 5) data.cell.styles.fontStyle = 'italic';
                    if (inf.detail) {
                        data.cell.styles.fontSize = 7;
                        data.cell.styles.cellPadding = { top: 3, right: 3, bottom: 3, left: 22 };
                    }
                }
                if (inf.detail && (data.column.index === 1 || data.column.index === 2)) data.cell.styles.textColor = inf.warna;
            },
            // Garis bawah untuk uraian Akun (level 6), seperti di tampilan SiMAB
            didDrawCell: (data) => {
                if (data.section !== 'body' || data.column.index !== 1) return;
                const inf = info[data.row.index];
                if (!inf || inf.depth !== 6) return;
                const fs = data.cell.styles.fontSize;
                const lh = fs * doc.getLineHeightFactor();
                const pad = data.cell.padding('left');
                const top = data.cell.y + data.cell.padding('top');
                doc.setLineWidth(0.4);
                doc.setDrawColor(20);
                data.cell.text.forEach((line, k) => {
                    const w = doc.getTextWidth(line);
                    const y = top + k * lh + fs * 0.95;
                    doc.line(data.cell.x + pad, y, data.cell.x + pad + w, y);
                });
            }
        });

        const tanggal = new Date().toISOString().split('T')[0];
        doc.save(`POK_${seksi === POK_UTUH_KEY ? 'Utuh' : seksi}_${tanggal}.pdf`);
    } catch (e) {
        console.error('Gagal export PDF:', e);
        alert('Gagal membuat file PDF: ' + (e.message || 'Terjadi kesalahan'));
    } finally {
        toggleDownloadBtnLoading(btn, false, originalHtml);
    }
}

window.initPokPage = initPokPage;
window.toggleSeksiGroup = toggleSeksiGroup;
window.loadPokData = loadPokData;
window.renderPok = renderPok;
window.searchPok = searchPok;
window.gotoSearchResult = gotoSearchResult;
window.toggleExpand = toggleExpand;
window.toggleExpandAll = toggleExpandAll;
window.openRekamModal = openRekamModal;
window.closeRekamModal = closeRekamModal;
window.cekKecukupanDana = cekKecukupanDana;
window.simpanData = simpanData;
window.openDetilModal = openDetilModal;
window.showDetilKegiatanInfo = showDetilKegiatanInfo;
window.filterDetil = filterDetil;
window.openPelaksanaModal = openPelaksanaModal;
window.closePelaksanaModal = closePelaksanaModal;
window.loadRefPegawai = loadRefPegawai;
window.submitPelaksana = submitPelaksana;
window.updatePelaksanaField = updatePelaksanaField;
window.deletePelaksanaRow = deletePelaksanaRow;
window.simpanPelaksana = simpanPelaksana;
window.downloadSeksiExcel = downloadSeksiExcel;
window.downloadSeksiPDF = downloadSeksiPDF;
window.fetchRefCoaData = fetchRefCoaData;
window.copyKodeAkun = copyKodeAkun;

// ========================================
// UNDUH DAFTAR KEGIATAN PER KODE POK (PDF atau Excel)
// ========================================
async function pokAmbilKegiatanMak(mak) {
    await waitSupabaseAuthReady();
    let rawRows = window.kegiatanRowsCache;
    if (!rawRows) {
        rawRows = await sbFetchAll('kegiatan');
        window.kegiatanRowsCache = rawRows;
    }
    const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
    const tahunAktif = await getTahunAktif();
    const isSuperadminView = false; // data SELALU mengikuti satker terpilih (superadmin di Kanwil tidak melihat data KPKNL)
    return rawRows
        .filter(d => Number(d.tahun) === tahunAktif && (isSuperadminView || d.kantor_id === kantorAktif)
            && String(d.mak || '').trim() === String(mak || '').trim())
        .sort((a, b) => String(a.tgl_mulai || a.tgl_st || '').localeCompare(String(b.tgl_mulai || b.tgl_st || '')));
}

function pokTglId(v) {
    if (!v) return '';
    const d = new Date(v);
    return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function pokUnduhKegiatan(idx) {
    const item = window.rawPokData[idx];
    if (!item) return;
    const { overlay, popup } = pokOpenOverlay(`
        <h3 class="text-center text-[16px] font-semibold" style="color: var(--label);">Unduh Daftar Kegiatan</h3>
        <div class="text-center text-[12px] break-all" style="color: var(--label-secondary);">${item.kode}<br>${item.uraian || ''}</div>
        <div class="flex gap-3 mt-2">
            <button id="pokUnduhPdf" class="flex-1 py-3 rounded-xl text-sm font-semibold text-white" style="background: var(--ios-red);"><i class="fa-solid fa-file-pdf mr-1"></i> PDF</button>
            <button id="pokUnduhXls" class="flex-1 py-3 rounded-xl text-sm font-semibold text-white" style="background: var(--ios-green);"><i class="fa-solid fa-file-excel mr-1"></i> Excel</button>
        </div>
        <button id="pokUnduhBatal" class="mt-1 py-2 rounded-xl text-sm" style="background: var(--field-bg); color: var(--label);">Batal</button>
    `, 'max-w-sm');
    const tutup = () => overlay.remove();
    popup.querySelector('#pokUnduhBatal').onclick = tutup;
    overlay.addEventListener('click', e => { if (e.target === overlay) tutup(); });

    const jalankan = async (jenis, tombol) => {
        const asal = tombol.innerHTML;
        tombol.disabled = true;
        tombol.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyiapkan...';
        try {
            const rows = await pokAmbilKegiatanMak(item.kode);
            if (rows.length === 0) { alert('Belum ada kegiatan pada kode ini.'); tombol.disabled = false; tombol.innerHTML = asal; return; }
            if (jenis === 'pdf') await pokUnduhKegiatanPDF(item, rows); else await pokUnduhKegiatanExcel(item, rows);
            tutup();
        } catch (e) {
            console.error(e);
            alert('Gagal mengunduh: ' + (e.message || e));
            tombol.disabled = false; tombol.innerHTML = asal;
        }
    };
    popup.querySelector('#pokUnduhPdf').onclick = ev => jalankan('pdf', ev.currentTarget);
    popup.querySelector('#pokUnduhXls').onclick = ev => jalankan('xls', ev.currentTarget);
}

function pokNamaBerkasKegiatan(item, ekstensi) {
    return `Kegiatan_${String(item.kode).replace(/[^0-9A-Za-z.]+/g, '_')}.${ekstensi}`;
}

async function pokUnduhKegiatanExcel(item, rows) {
    await ensureExcelLib();
    const total = rows.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
    const aoa = [
        ['Daftar Kegiatan'],
        ['Kode (MAK)', item.kode],
        ['Uraian', item.uraian || ''],
        ['Sumber Dana', item.sumber || ''],
        ['Pagu', Number(item.pagu) || 0],
        ['Blokir', Number(item.blokir) || 0],
        ['Realisasi', Number(item.realisasi) || 0],
        ['Sisa', Number(item.sisa) || 0],
        [],
        ['No', 'Uraian / No ST', 'Pelaksana', 'Tujuan', 'Tgl ST', 'Tgl Mulai', 'Tgl Selesai', 'Jumlah', 'Status', 'Nomor SPM', 'Tgl SP2D']
    ];
    rows.forEach((r, n) => aoa.push([n + 1, r.uraian || '', r.pelaksana || '', r.tujuan || '', pokTglId(r.tgl_st), pokTglId(r.tgl_mulai), pokTglId(r.tgl_selesai), Number(r.jumlah) || 0, r.status || '', r.nomor_spm || '', pokTglId(r.tgl_sp2d)]));
    aoa.push(['', '', '', '', '', '', 'Total', total]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 5 }, { wch: 46 }, { wch: 26 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 22 }, { wch: 12 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kegiatan');
    XLSX.writeFile(wb, pokNamaBerkasKegiatan(item, 'xlsx'));
}

async function pokUnduhKegiatanPDF(item, rows) {
    await ensurePdfLibs();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const fmt = n => Number(n || 0).toLocaleString('id-ID');
    doc.setFontSize(13);
    doc.text('Daftar Kegiatan', 40, 32);
    doc.setFontSize(9);
    doc.text(`Kode  : ${item.kode}`, 40, 48);
    const uraian = doc.splitTextToSize(`Uraian: ${item.uraian || '-'}`, 760);
    doc.text(uraian, 40, 60);
    const y = 60 + uraian.length * 11;
    doc.text(`Sumber dana: ${item.sumber || '-'}   |   Pagu: ${fmt(item.pagu)}   |   Blokir: ${fmt(item.blokir)}   |   Realisasi: ${fmt(item.realisasi)}   |   Sisa: ${fmt(item.sisa)}`, 40, y + 4);
    doc.setTextColor(120);
    doc.text(`Dicetak: ${new Date().toLocaleDateString('id-ID')}`, 40, y + 18);
    doc.setTextColor(0);

    const total = rows.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
    const body = rows.map((r, n) => [n + 1, r.uraian || '', r.pelaksana || '', r.tujuan || '', pokTglId(r.tgl_st), fmt(r.jumlah), r.status || '', r.nomor_spm || '']);
    doc.autoTable({
        startY: y + 28,
        head: [['No', 'Uraian / No ST', 'Pelaksana', 'Tujuan', 'Tgl ST', 'Jumlah', 'Status', 'Nomor SPM']],
        body,
        foot: [['', '', '', '', 'Total', fmt(total), '', '']],
        styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
        headStyles: { fillColor: [10, 46, 110] },
        footStyles: { fillColor: [235, 235, 240], textColor: 0, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 26, halign: 'center' }, 1: { cellWidth: 200 }, 5: { halign: 'right', cellWidth: 70 }, 6: { cellWidth: 60 } }
    });
    doc.save(pokNamaBerkasKegiatan(item, 'pdf'));
}
window.pokUnduhKegiatan = pokUnduhKegiatan;

