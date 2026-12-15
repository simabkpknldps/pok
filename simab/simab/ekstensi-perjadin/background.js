/**
 * background.js — Service worker
 * -----------------------------------------------------------------------
 * Kenapa query Supabase dilakukan di sini (bukan langsung di content.js)?
 * Halaman satu.kemenkeu.go.id punya CSP (Content Security Policy) sendiri
 * yang mungkin memblokir fetch ke domain luar (Supabase). Service worker
 * extension TIDAK terikat CSP halaman yang dikunjungi, jadi lebih aman
 * dipakai buat semua panggilan API keluar.
 *
 * Sesi login (access_token) disimpan di chrome.storage.local — sekali
 * login, tetap tersimpan sampai logout manual atau token kadaluarsa.
 * -----------------------------------------------------------------------
 */

const SUPABASE_URL = "https://iqedxrjcosorjwsawowk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_GrguFKOgL0M3uFDoVKLHYw_1dYG19O2";

// ---- Login (NIP + password, sama pola dgn aplikasi web SiMAB) ----
async function login(nip, password) {
    const email = `${String(nip).trim()}@simab.local`;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error_description || data.msg || 'Login gagal.');

    // Ambil kantor_id pegawai ini SEKALIAN pas login -- itu yang jadi patokan
    // filter satker seterusnya (otomatis, bukan pilihan manual, sama pola dgn
    // extension "SiMAB → SAKTI SPBy").
    const profilRes = await fetch(
        `${SUPABASE_URL}/rest/v1/pegawai?id=eq.${encodeURIComponent(nip)}&select=id,nama,kantor_id`,
        { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${data.access_token}` } }
    );
    const profilRows = await profilRes.json();
    if (!profilRes.ok || !profilRows || profilRows.length === 0) {
        throw new Error('Login berhasil tapi profil pegawai tidak ditemukan di SiMAB.');
    }
    const profil = profilRows[0];
    if (!profil.kantor_id) {
        throw new Error('Akun ini belum terdaftar di kantor manapun (kantor_id kosong) -- tidak bisa dipakai extension ini.');
    }

    const existing = await chrome.storage.local.get(['simab_tahun']);

    await chrome.storage.local.set({
        simab_access_token: data.access_token,
        simab_refresh_token: data.refresh_token,
        simab_nip: nip,
        simab_nama: profil.nama || nip,
        simab_kantor_id: profil.kantor_id,
        simab_tahun: existing.simab_tahun || new Date().getFullYear(),
        simab_login_at: Date.now()
    });
    invalidateAllCaches();
    return true;
}

async function logout() {
    await chrome.storage.local.remove(['simab_access_token', 'simab_refresh_token', 'simab_nip', 'simab_nama', 'simab_kantor_id', 'simab_login_at']);
    invalidateAllCaches();
}

async function getSession() {
    const s = await chrome.storage.local.get(['simab_access_token', 'simab_nip', 'simab_nama', 'simab_kantor_id', 'simab_tahun']);
    return s.simab_access_token
        ? { accessToken: s.simab_access_token, nip: s.simab_nip, nama: s.simab_nama, kantorId: s.simab_kantor_id, tahun: s.simab_tahun || new Date().getFullYear() }
        : null;
}

// Dipanggil dari popup saat user ubah field Tahun -- tidak perlu login ulang.
async function setTahun(tahun) {
    await chrome.storage.local.set({ simab_tahun: Number(tahun) });
    invalidateAllCaches();
}

// Ambil kantor_id + tahun aktif sesi ini (dipakai semua fungsi getAll*Rows).
async function getKantorTahunAktif() {
    const s = await chrome.storage.local.get(['simab_kantor_id', 'simab_tahun']);
    if (!s.simab_kantor_id) throw new Error('Belum login / kantor_id tidak ditemukan. Login ulang lewat popup extension.');
    return { kantorId: s.simab_kantor_id, tahun: s.simab_tahun || new Date().getFullYear() };
}

// Refresh token kalau access_token sudah lama (Supabase access_token umumnya
// berlaku 1 jam) — dipanggil otomatis sebelum query kalau perlu.
async function refreshSessionIfNeeded() {
    const s = await chrome.storage.local.get(['simab_access_token', 'simab_refresh_token', 'simab_login_at']);
    if (!s.simab_access_token) return null;

    const umur = Date.now() - (s.simab_login_at || 0);
    if (umur < 50 * 60 * 1000) return s.simab_access_token; // masih < 50 menit, anggap aman

    if (!s.simab_refresh_token) return s.simab_access_token; // tidak ada refresh token, coba pakai yg lama

    try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
            body: JSON.stringify({ refresh_token: s.simab_refresh_token })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error_description || 'Gagal refresh sesi.');

        await chrome.storage.local.set({
            simab_access_token: data.access_token,
            simab_refresh_token: data.refresh_token,
            simab_login_at: Date.now()
        });
        return data.access_token;
    } catch (e) {
        console.error('Gagal refresh sesi:', e);
        return s.simab_access_token; // fallback pakai yg lama, biar tetap dicoba
    }
}

// ---- Ambil SEMUA kegiatan (id, uraian, status) — dipakai buat cocokkan
// Nomor ST DAN cek apakah perlu update LPT ----
// Di-cache 3 menit di memori service worker, supaya buka banyak tab/baris
// tidak nembak Supabase berkali-kali dalam waktu singkat.
let _kegiatanCache = null;
let _kegiatanCacheAt = 0;
let _kegiatanCacheKey = null;
const CACHE_TTL_MS = 3 * 60 * 1000;
let _adaKolomLpt = true;   // false bila supabase-lpt-dokumen.sql belum dijalankan

async function getAllKegiatanRows(forceRefresh) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const cacheKey = `${kantorId}|${tahun}`;
    if (!forceRefresh && _kegiatanCache && _kegiatanCacheKey === cacheKey && (Date.now() - _kegiatanCacheAt) < CACHE_TTL_MS) {
        return _kegiatanCache;
    }

    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login. Buka popup extension dan login dulu.');

    const PAGE_SIZE = 1000;
    let all = [];
    let from = 0;
    while (true) {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/kegiatan?select=id,uraian,status,nomor_spm${_adaKolomLpt ? ',lpt_link' : ''}` +
            `&kantor_id=eq.${encodeURIComponent(kantorId)}&tahun=eq.${encodeURIComponent(tahun)}` +
            `&order=id&offset=${from}&limit=${PAGE_SIZE}`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }
        );
        if (res.status === 401) {
            throw new Error('Sesi SiMAB habis, silakan login ulang lewat popup extension.');
        }
        if (!res.ok) {
            const errText = await res.text();
            if (_adaKolomLpt && /lpt_link/i.test(errText)) { _adaKolomLpt = false; all = []; from = 0; continue; }   // kolom belum dibuat: jalan tanpa fitur LPT
            throw new Error(`Gagal ambil data (${res.status}): ${errText}`);
        }
        const rows = await res.json();
        all = all.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }

    _kegiatanCache = all;
    _kegiatanCacheAt = Date.now();
    _kegiatanCacheKey = cacheKey;
    return all;
}

// Update 1 baris kegiatan: tgl_lpt = hari ini, status = 'LPT'.
async function updateKegiatanJadiLpt(id) {
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login.');

    const todayStr = new Date().toISOString().split('T')[0];
    const res = await fetch(`${SUPABASE_URL}/rest/v1/kegiatan?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal'
        },
        body: JSON.stringify({ tgl_lpt: todayStr, status: 'LPT' })
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gagal update LPT (${res.status}): ${errText}`);
    }
}

// Cocokkan tiap ST code (yg sudah dinormalisasi/di-pad) terhadap field uraian
// (substring, case-insensitive). items = [{stCode, laporanTersedia}].
// - found: ada baris kegiatan yg uraiannya cocok
// - lptUpdated: true kalau ADA baris yg barusan diupdate jadi LPT (hanya
//   terjadi kalau laporanTersedia=true DAN status baris itu masih 'Terlaksana'
//   -- status LAIN (termasuk 'LPT' yg sudah LPT) SELALU di-skip, tidak diubah).
async function checkAndUpdateLpt(items, forceRefresh) {
    const allRows = await getAllKegiatanRows(forceRefresh);
    const result = {};
    let adaYgDiupdate = false;

    for (const item of items) {
        const kodeLower = item.stCode.toLowerCase();
        const matches = allRows.filter(r => String(r.uraian || '').toLowerCase().includes(kodeLower));
        const found = matches.length > 0;
        let lptUpdated = false;

        if (found && item.laporanTersedia) {
            for (const m of matches) {
                if (m.status === 'Terlaksana') {
                    try {
                        await updateKegiatanJadiLpt(m.id);
                        m.status = 'LPT'; // update cache di memori juga, hindari update dobel dlm 1 batch yg sama
                        lptUpdated = true;
                        adaYgDiupdate = true;
                        console.log('[SiMAB] LPT diupdate utk kegiatan id', m.id, '(ST:', item.stCode, ')');
                    } catch (e) {
                        console.error('[SiMAB] Gagal update LPT utk', m.id, e);
                    }
                }
                // status selain 'Terlaksana' (termasuk sudah 'LPT') -> di-skip, tidak disentuh sama sekali.
            }
        }

        // Nomor SPM / SPBy dari awalan uraian "(SPM-0155)" / "(SPBy-1157)" atau kolom nomor_spm
        const spm = [];
        matches.forEach(m => {
            const t = String(m.uraian || '').match(/\((SPM|SPBy)-(\d+)\)/i);
            const jenis = t ? t[1].toUpperCase() : '';
            const pad = (x) => String(x).replace(/\D/g, '').padStart(4, '0');
            const spmKol = m.nomor_spm ? 'SPM-' + pad(m.nomor_spm) : '';
            let n = '';
            if (jenis === 'SPM') n = 'LS / SPM-' + pad(m.nomor_spm ? m.nomor_spm : t[2]);   // kolom nomor_spm lebih tepercaya daripada awalan uraian
            else if (jenis === 'SPBY') n = 'SPBy-' + t[2] + (spmKol ? ' / ' + spmKol : '');
            else n = spmKol;
            if (n && !spm.includes(n)) spm.push(n);
        });
        result[item.stCode] = { found, lptUpdated, spm, adaLptLink: matches.some(m => !!m.lpt_link), kolomLpt: _adaKolomLpt };
    }

    // Cache sudah berubah krn ada update -> paksa refresh di panggilan berikutnya
    // (bukan tunggu TTL 3 menit), biar status terbaru selalu akurat.
    if (adaYgDiupdate) {
        _kegiatanCache = null;
    }

    return result;
}

// ---- Ambil data kegiatan LENGKAP (dipakai popup mini di halaman kemenkeu) ----
let _kegiatanFullCache = null;
let _kegiatanFullCacheAt = 0;
let _kegiatanFullCacheKey = null;

async function getAllKegiatanFull(forceRefresh) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const cacheKey = `${kantorId}|${tahun}`;
    if (!forceRefresh && _kegiatanFullCache && _kegiatanFullCacheKey === cacheKey && (Date.now() - _kegiatanFullCacheAt) < CACHE_TTL_MS) {
        return _kegiatanFullCache;
    }
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login. Buka popup extension dan login dulu.');

    const cols = 'id,mak,uraian,pelaksana,tujuan,tgl_st,tgl_mulai,tgl_selesai,tgl_lpt,tgl_bayar,jumlah,user,status,tgl_sp2d,nomor_spm,dokumen_link,spby_link';
    const PAGE_SIZE = 1000;
    let all = [];
    let from = 0;
    while (true) {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/kegiatan?select=${cols}` +
            `&kantor_id=eq.${encodeURIComponent(kantorId)}&tahun=eq.${encodeURIComponent(tahun)}` +
            `&order=id&offset=${from}&limit=${PAGE_SIZE}`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }
        );
        if (res.status === 401) throw new Error('Sesi SiMAB habis, silakan login ulang lewat popup extension.');
        if (!res.ok) throw new Error(`Gagal ambil data (${res.status}): ${await res.text()}`);
        const rows = await res.json();
        all = all.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    _kegiatanFullCache = all;
    _kegiatanFullCacheAt = Date.now();
    _kegiatanFullCacheKey = cacheKey;
    return all;
}

// ---- Ambil daftar POK (dipakai popup "Pilih MAK" di Tambah Kegiatan) ----
let _pokCache = null;
let _pokCacheAt = 0;
let _pokCacheKey = null;

// ---- Ambil daftar Pegawai (dipakai saran otomatis field Pelaksana) ----
// SENGAJA TIDAK difilter kantor_id/tahun -- fitur perekaman Pelaksana harus
// tetap bisa menyarankan SEMUA pegawai terdaftar lintas kantor (konsisten
// sama aturan yang sama di aplikasi web).
let _pegawaiCache = null;
let _pegawaiCacheAt = 0;

async function getAllPegawaiRows(forceRefresh) {
    if (!forceRefresh && _pegawaiCache && (Date.now() - _pegawaiCacheAt) < CACHE_TTL_MS) return _pegawaiCache;
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login.');

    const PAGE_SIZE = 1000;
    let all = [];
    let from = 0;
    while (true) {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/pegawai?select=id,nama&order=nama&offset=${from}&limit=${PAGE_SIZE}`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) throw new Error(`Gagal ambil data pegawai (${res.status}): ${await res.text()}`);
        const rows = await res.json();
        all = all.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    _pegawaiCache = all;
    _pegawaiCacheAt = Date.now();
    return all;
}

async function getAllPokRows(forceRefresh) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const cacheKey = `${kantorId}|${tahun}`;
    if (!forceRefresh && _pokCache && _pokCacheKey === cacheKey && (Date.now() - _pokCacheAt) < CACHE_TTL_MS) return _pokCache;
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login.');

    const PAGE_SIZE = 1000;
    let all = [];
    let from = 0;
    while (true) {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/pok?select=kode,uraian,sd,seksi,pagu` +
            `&kantor_id=eq.${encodeURIComponent(kantorId)}&tahun=eq.${encodeURIComponent(tahun)}` +
            `&order=kode&offset=${from}&limit=${PAGE_SIZE}`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) throw new Error(`Gagal ambil data POK (${res.status}): ${await res.text()}`);
        const rows = await res.json();
        all = all.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    // TIDAK di-dedup -- 1 kode bisa beda Seksi dgn Pagu beda2, semua dipertahankan
    // (dipakai buat tampilan bertingkat per Seksi, sama kayak halaman POK web).
    _pokCache = all;
    _pokCacheAt = Date.now();
    _pokCacheKey = cacheKey;
    return all;
}

// ---- Ambil semua Blokir (dipakai bareng POK: Sisa = Pagu - Blokir - Realisasi) ----
let _blokirCache = null;
let _blokirCacheAt = 0;
let _blokirCacheKey = null;

async function getAllBlokirRows(forceRefresh) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const cacheKey = `${kantorId}|${tahun}`;
    if (!forceRefresh && _blokirCache && _blokirCacheKey === cacheKey && (Date.now() - _blokirCacheAt) < CACHE_TTL_MS) return _blokirCache;
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login.');

    const PAGE_SIZE = 1000;
    let all = [];
    let from = 0;
    while (true) {
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/blokir?select=id,nilai` +
            `&kantor_id=eq.${encodeURIComponent(kantorId)}&tahun=eq.${encodeURIComponent(tahun)}` +
            `&order=id&offset=${from}&limit=${PAGE_SIZE}`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) throw new Error(`Gagal ambil data Blokir (${res.status}): ${await res.text()}`);
        const rows = await res.json();
        all = all.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    _blokirCache = all;
    _blokirCacheAt = Date.now();
    _blokirCacheKey = cacheKey;
    return all;
}

function genId(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let id = '';
    for (let i = 0; i < len; i++) id += chars.charAt(Math.floor(Math.random() * chars.length));
    return id;
}

// Sama persis kgComputeStatus di aplikasi web — dijaga konsisten.
function computeKegiatanStatus(tglMulai, tglLPT, tglBayar, tglSP2D) {
    if (tglSP2D) return 'Selesai';
    if (tglBayar) return 'Terbayar';
    if (tglLPT) return 'LPT';
    if (tglMulai) {
        const mulai = new Date(tglMulai);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        mulai.setHours(0, 0, 0, 0);
        if (!isNaN(mulai.getTime()) && mulai.getTime() > today.getTime()) return 'Rekam Data';
    }
    return 'Terlaksana';
}

function normDateVal(v) {
    const s = String(v || '').trim();
    return s ? s : null;
}

function invalidateKegiatanCaches() {
    _kegiatanCache = null;
    _kegiatanFullCache = null;
}

// Reset SEMUA cache (kegiatan, POK, blokir -- pegawai TIDAK termasuk, tetap
// aman dipertahankan krn tidak bergantung kantor/tahun). Dipanggil pas
// login/logout/ganti tahun, supaya tidak ada data "nyasar" dari kantor atau
// tahun sebelumnya kebawa ke sesi baru.
function invalidateAllCaches() {
    _kegiatanCache = null;
    _kegiatanCacheKey = null;
    _kegiatanFullCache = null;
    _kegiatanFullCacheKey = null;
    _pokCache = null;
    _pokCacheKey = null;
    _blokirCache = null;
    _blokirCacheKey = null;
}

async function apiFetch(path, options) {
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login.');
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        ...options,
        headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            ...(options?.headers || {})
        }
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gagal (${res.status}): ${errText}`);
    }
    return res;
}

// ---- Tambah Kegiatan baru ----
async function insertKegiatan(data) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const idBaru = genId(10);
    const todayStr = new Date().toISOString().split('T')[0];
    await apiFetch('kegiatan', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
            id: idBaru, mak: data.mak, uraian: data.uraian, pelaksana: '',
            tujuan: data.tujuan || '', tgl_st: normDateVal(data.tglSt),
            tgl_mulai: null, tgl_selesai: null, tgl_lpt: null, tgl_bayar: null,
            jumlah: Number(data.jumlah) || 0, user: data.namaUser || '', status: 'Rekam Data',
            tgl_sp2d: null, nomor_spm: '', dokumen_link: '', spby_link: '',
            tgl_rekam: todayStr, perbantuan: false,
            kantor_id: kantorId, tahun: tahun
        })
    });
    invalidateKegiatanCaches();
    return idBaru;
}

// ---- Ubah Kegiatan (uraian/pelaksana/tujuan/tgl_st/jumlah saja, MAK tidak diubah dari sini) ----
async function updateKegiatan(id, data) {
    await apiFetch(`kegiatan?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
            uraian: data.uraian, pelaksana: data.pelaksana, tujuan: data.tujuan,
            tgl_st: normDateVal(data.tglSt), jumlah: Number(data.jumlah) || 0
        })
    });
    invalidateKegiatanCaches();
}

// ---- Simpan Pelaksana: hapus baris lama, buat 1 baris baru per pelaksana ----
// (sama persis pola di aplikasi web — kgShowPelaksanaPopup)
async function savePelaksana(idLama, mak, uraian, tujuan, tglSt, namaUser, pelaksanaList) {
    const { kantorId, tahun } = await getKantorTahunAktif();

    await apiFetch(`kegiatan?id=eq.${encodeURIComponent(idLama)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
    });

    const todayStr = new Date().toISOString().split('T')[0];
    const rowsBaru = pelaksanaList.map(p => {
        const status = computeKegiatanStatus(p.tglMulai, '', '', '');
        return {
            id: genId(10), mak, uraian, pelaksana: p.nama, tujuan,
            tgl_st: normDateVal(tglSt), tgl_mulai: normDateVal(p.tglMulai), tgl_selesai: normDateVal(p.tglSelesai),
            tgl_lpt: null, tgl_bayar: null, jumlah: Number(p.jumlah) || 0,
            user: namaUser, status, tgl_sp2d: null, nomor_spm: '',
            dokumen_link: '', spby_link: '', tgl_rekam: todayStr, perbantuan: false,
            kantor_id: kantorId, tahun: tahun
        };
    });
    await apiFetch('kegiatan', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(rowsBaru)
    });
    invalidateKegiatanCaches();
}

// =========================================================================
// KIRIM KE SiMAB (v1.1): PDF Surat Tugas dari e-Perjadin -> dibaca fungsi
// "jarwo" (mode extract, sama dengan unggah dokumen di Jarwo) -> setelah
// dikonfirmasi pengguna disimpan sebagai kegiatan + PDF ke Google Drive.
// =========================================================================

// Alamat Apps Script unggah ST (sama dengan ST_GAS_URL di js/lpt.js web SiMAB).
const ST_GAS_URL = 'https://script.google.com/macros/s/AKfycby3E_emL2ScDWB-bytx40pCA_sb5wFIqQASRytgvSJuzn-1ZsMb8ld_QdsSSdOCsrzjEg/exec';

// Service worker MV3 bisa dimatikan Chrome saat menunggu lama; panggilan API
// ekstensi berkala menjaganya tetap hidup selama proses panjang berjalan.
async function denganJagaHidup(fn) {
    const t = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => { }); } catch (e) { /* abaikan */ } }, 20000);
    try { return await fn(); } finally { clearInterval(t); }
}

function bufKeBase64(buf) {
    const u8 = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
}

// Unduh PDF dari tautan (dengan cookie sesi e-Perjadin). Dipakai bila link ST berupa tautan langsung.
async function unduhPdfDariUrl(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('Unduh PDF gagal (' + res.status + ')');
    const buf = await res.arrayBuffer();
    const kepala = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
    if (kepala.indexOf('%PDF') !== 0) throw new Error('Tautan itu bukan PDF.');
    return { base64: bufKeBase64(buf), ukuran: buf.byteLength };
}

// Baca dokumen lewat fungsi Jarwo (AI) -> draf Surat Tugas (pelaksana, uang harian, saran MAK).
async function jarwoBacaPdf(base64, hint) {
    const accessToken = await refreshSessionIfNeeded();
    if (!accessToken) throw new Error('Belum login. Buka popup extension dan login dulu.');
    const { kantorId, tahun } = await getKantorTahunAktif();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/jarwo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ mode: 'extract', file: { mime: 'application/pdf', data: base64 }, hint: hint || '', kantor: kantorId, tahun }),
        signal: AbortSignal.timeout(130000)
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Sesi SiMAB habis, silakan login ulang lewat popup extension.');
    if (!res.ok) throw new Error(j.error || ('Error ' + res.status));
    return j.draft;
}

// Cek nomor ST sudah tercatat (semua tahun, kantor aktif) -- sama dengan cekSTGanda di Jarwo.
async function cekStGanda(uraian) {
    const t = String(uraian || '').trim().replace(/[%_,()*]/g, ' ').trim();
    if (t.length < 5) return [];
    const { kantorId } = await getKantorTahunAktif();
    const res = await apiFetch(`kegiatan?select=id,uraian,pelaksana,jumlah,status&kantor_id=eq.${encodeURIComponent(kantorId)}&uraian=ilike.${encodeURIComponent('*' + t + '*')}&limit=8`);
    return await res.json();
}

function nomorStBersih(uraian) {
    const s = String(uraian || '');
    const m = s.match(/ST-\d+\/[A-Za-z0-9.\-]+\/\d{4}/);
    return m ? m[0] : s.replace(/^\s*\((?:RM|PNBP)\)\s*/i, '').trim();
}

// Simpan Surat Tugas: satu baris kegiatan per pelaksana (persis jalur Jarwo), lalu PDF ke Drive.
async function simpanSuratTugas(d) {
    const { kantorId, tahun } = await getKantorTahunAktif();
    const sesi = await getSession();
    const mak = String(d.mak || '').trim();
    if (!mak) throw new Error('MAK wajib diisi');
    const uraian = String(d.uraian || '').trim();
    if (!uraian) throw new Error('Uraian (No. ST) wajib diisi');
    const rows = (d.pelaksana || []).map(p => ({ nama: String(p.nama || '').trim(), jumlah: Number(p.jumlah) || 0 })).filter(p => p.nama);
    if (!rows.length) throw new Error('Pelaksana kosong');

    if (!d.force) {
        const dup = await cekStGanda(uraian);
        if (dup.length) return { ok: true, duplikat: dup.map(x => ({ pelaksana: x.pelaksana, jumlah: x.jumlah, status: x.status })) };
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const user = (sesi && sesi.nama) || '';
    const ins = rows.map(p => ({
        id: genId(10), mak, uraian, pelaksana: p.nama, tujuan: d.tujuan || '',
        tgl_st: normDateVal(d.tglSt), tgl_mulai: normDateVal(d.tglMulai), tgl_selesai: normDateVal(d.tglSelesai),
        tgl_lpt: null, tgl_bayar: null, jumlah: p.jumlah, user,
        status: computeKegiatanStatus(d.tglMulai, '', '', ''), tgl_sp2d: null, nomor_spm: '', dokumen_link: '', spby_link: '',
        tgl_rekam: todayStr, perbantuan: false, kantor_id: kantorId, tahun
    }));
    await apiFetch('kegiatan', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(ins) });
    invalidateKegiatanCaches();

    const hasil = { ok: true, ids: ins.map(x => x.id), total: ins.reduce((t, x) => t + x.jumlah, 0), stOk: false, stGagal: '' };

    // MAK perjalanan dinas + PDF ST -> Google Drive, tautan masuk kolom st_link (sama dengan Jarwo).
    if (/52411[13]/.test(mak) && d.pdfBase64) {
        try {
            const r = await fetch(ST_GAS_URL, {
                method: 'POST',
                body: JSON.stringify({ action: 'uploadStKegiatan', id: ins[0].id, fileData: d.pdfBase64, fileName: d.fileName || 'surat-tugas.pdf', uraian, nomorST: nomorStBersih(uraian) }),
                signal: AbortSignal.timeout(90000)
            });
            if (!r.ok) throw new Error('Server Drive error ' + r.status);
            const j = await r.json();
            if (!j || j.status !== 'success' || !j.link) throw new Error((j && j.message) || 'Unggah ST ke Drive gagal.');
            await apiFetch(`kegiatan?id=in.(${ins.map(x => encodeURIComponent(x.id)).join(',')})`, {
                method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ st_link: j.link })
            });
            hasil.stOk = true;
        } catch (e) { hasil.stGagal = e.message || String(e); }
    }
    try { await apiFetch('jarwo_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ kantor_id: kantorId, aksi: 'simpan', keterangan: 'surat_tugas (ekstensi e-Perjadin)' }) }); } catch (e) { /* log opsional */ }
    invalidateKegiatanCaches();
    return hasil;
}

// Simpan dokumen LPT: PDF -> Google Drive, tautan masuk kolom lpt_link semua pelaksana dengan nomor ST yang sama.
async function simpanLpt(stCode, base64, namaBerkas) {
    if (!_adaKolomLpt) throw new Error('Kolom lpt_link belum ada. Jalankan supabase-lpt-dokumen.sql di Supabase dulu.');
    const kode = String(stCode || '').toLowerCase();
    if (!kode || !base64) throw new Error('Data LPT tidak lengkap.');
    const rows = (await getAllKegiatanRows(true)).filter(r => String(r.uraian || '').toLowerCase().includes(kode));
    if (!rows.length) throw new Error('Kegiatan dengan nomor ST itu tidak ditemukan di SiMAB.');
    const r = await fetch(ST_GAS_URL, {
        method: 'POST',
        body: JSON.stringify({ action: 'uploadLptKegiatan', id: rows[0].id, fileData: base64, fileName: namaBerkas || 'lpt.pdf', nomorST: nomorStBersih(stCode) }),
        signal: AbortSignal.timeout(90000)
    });
    if (!r.ok) throw new Error('Server Drive error ' + r.status);
    const j = await r.json();
    if (!j || j.status !== 'success' || !j.link) {
        throw new Error(((j && j.message) || 'Unggah LPT ke Drive gagal.') + (/Action tidak ditemukan/i.test((j && j.message) || '') ? ' (Apps Script belum diperbarui dengan aksi uploadLptKegiatan.)' : ''));
    }
    await apiFetch(`kegiatan?id=in.(${rows.map(x => encodeURIComponent(x.id)).join(',')})`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ lpt_link: j.link })
    });
    invalidateKegiatanCaches();
    return { link: j.link, jumlah: rows.length };
}

// ---- Jembatan pesan dari content script / popup ----
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
        try {
            if (msg.type === 'LOGIN') {
                await login(msg.nip, msg.password);
                sendResponse({ ok: true });
            } else if (msg.type === 'LOGOUT') {
                await logout();
                sendResponse({ ok: true });
            } else if (msg.type === 'GET_SESSION') {
                const session = await getSession();
                sendResponse({ ok: true, session });
            } else if (msg.type === 'SET_TAHUN') {
                await setTahun(msg.tahun);
                sendResponse({ ok: true });
            } else if (msg.type === 'CHECK_ST_CODES') {
                const result = await checkAndUpdateLpt(msg.items, msg.forceRefresh);
                sendResponse({ ok: true, result });
            } else if (msg.type === 'GET_KEGIATAN_FULL') {
                const result = await getAllKegiatanFull(msg.forceRefresh);
                sendResponse({ ok: true, result });
            } else if (msg.type === 'GET_POK_LIST') {
                const result = await getAllPokRows(msg.forceRefresh);
                sendResponse({ ok: true, result });
            } else if (msg.type === 'GET_PEGAWAI_LIST') {
                const result = await getAllPegawaiRows(msg.forceRefresh);
                sendResponse({ ok: true, result });
            } else if (msg.type === 'GET_BLOKIR_LIST') {
                const result = await getAllBlokirRows(msg.forceRefresh);
                sendResponse({ ok: true, result });
            } else if (msg.type === 'INSERT_KEGIATAN') {
                const id = await insertKegiatan(msg.data);
                sendResponse({ ok: true, id });
            } else if (msg.type === 'UPDATE_KEGIATAN') {
                await updateKegiatan(msg.id, msg.data);
                sendResponse({ ok: true });
            } else if (msg.type === 'SAVE_PELAKSANA') {
                await savePelaksana(msg.idLama, msg.mak, msg.uraian, msg.tujuan, msg.tglSt, msg.namaUser, msg.pelaksanaList);
                sendResponse({ ok: true });
            } else if (msg.type === 'FETCH_PDF_URL') {
                sendResponse({ ok: true, result: await denganJagaHidup(() => unduhPdfDariUrl(msg.url)) });
            } else if (msg.type === 'JARWO_EXTRACT') {
                sendResponse({ ok: true, draft: await denganJagaHidup(() => jarwoBacaPdf(msg.base64, msg.hint)) });
            } else if (msg.type === 'SIMPAN_LPT') {
                const h = await denganJagaHidup(() => simpanLpt(msg.stCode, msg.base64, msg.fileName));
                sendResponse({ ok: true, link: h.link, jumlah: h.jumlah });
            } else if (msg.type === 'SIMPAN_ST') {
                sendResponse(await denganJagaHidup(() => simpanSuratTugas(msg.data)));
            } else {
                sendResponse({ ok: false, error: 'Tipe pesan tidak dikenal.' });
            }
        } catch (e) {
            sendResponse({ ok: false, error: e.message || String(e) });
        }
    })();
    return true; // async response
});
