/**
 * Pengirim antrean WA SiMAB untuk bot Ayyubi (Baileys).
 * Mengambil pesan dari tabel Supabase `wa_outbox` (status 'menunggu') lalu mengirimnya.
 * Dipakai untuk kode verifikasi nomor WA dan kode reset password.
 * Tanpa dependensi tambahan (memakai fetch bawaan Node 18+). Hub tidak perlu dibuka ke internet.
 *
 * .env bot:
 *   SIMAB_SUPABASE_URL=https://iqedxrjcosorjwsawowk.supabase.co
 *   SIMAB_SERVICE_KEY=<service_role key proyek SiMAB>   (RAHASIA, jangan dibagikan)
 *
 * Pemasangan (setelah koneksi Baileys siap, sock = hasil makeWASocket):
 *   const { mulaiOutboxSimab, catatBalasanSimab } = require('./wa-outbox-worker');
 *   mulaiOutboxSimab(sock);
 *   catatBalasanSimab(sock);   // opsional: pantau balasan pegawai (dibaca superadmin)
 * Bila `sock` diganti saat sambung ulang, panggil mulaiOutboxSimab(sockBaru) lagi (pekerja lama berhenti otomatis).
 */
const URL_ = process.env.SIMAB_SUPABASE_URL;
const KEY = process.env.SIMAB_SERVICE_KEY;
const JEDA_MS = 4000;
const MAKS_COBA = 3;

let pekerjaAktif = 0;

const H = () => ({ apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' });
async function rest(path, init = {}) {
    const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...H(), Prefer: 'return=representation', ...(init.headers || {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error(`supabase ${r.status}: ${t.slice(0, 160)}`);
    return t ? JSON.parse(t) : [];
}

async function kerjakan(sock) {
    // klaim atomik: hanya satu pekerja yang berhasil mengubah menunggu -> proses
    const daftar = await rest('wa_outbox?select=id&status=eq.menunggu&order=id.asc&limit=5');
    for (const { id } of daftar) {
        const klaim = await rest(`wa_outbox?id=eq.${id}&status=eq.menunggu`, { method: 'PATCH', body: JSON.stringify({ status: 'proses' }) });
        if (!klaim.length) continue;
        const m = klaim[0];
        try {
            const jid = String(m.no_wa).replace(/\D/g, '') + '@s.whatsapp.net';
            const cek = await sock.onWhatsApp(jid).catch(() => null);
            if (cek && cek[0] && cek[0].exists === false) throw new Error('nomor tidak terdaftar di WhatsApp');
            const kirim = sock.__kirimAsli || sock.sendMessage.bind(sock);   // pesan antrean SiMAB tidak ikut ditahan "bot diam"
            await kirim((cek && cek[0] && cek[0].jid) || jid, { text: m.pesan });
            // hanya pengingat SiMAB (bertanda Bot SiMAB) yang dicatat ke riwayat; kode OTP/reset tidak pernah dicatat
            if (/Bot SiMAB/.test(m.pesan)) await rest('wa_inbox', { method: 'POST', body: JSON.stringify({ no_wa: norm(m.no_wa), pesan: String(m.pesan).slice(0, 2000), arah: 'bot' }) }).catch(() => { });
            // kode tidak disimpan setelah terkirim
            await rest(`wa_outbox?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'terkirim', pesan: '[terkirim]', dikirim_pada: new Date().toISOString() }) });
        } catch (e) {
            const coba = (m.percobaan || 0) + 1;
            const habis = coba >= MAKS_COBA || /tidak terdaftar/.test(String(e.message));
            await rest(`wa_outbox?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status: habis ? 'gagal' : 'menunggu', percobaan: coba, error: String(e.message).slice(0, 200), ...(habis ? { pesan: '[gagal]' } : {}) }) }).catch(() => { });
        }
    }
}

function mulaiOutboxSimab(sock) {
    if (!URL_ || !KEY) { console.warn('[outbox-simab] SIMAB_SUPABASE_URL / SIMAB_SERVICE_KEY belum diisi, pengirim tidak aktif.'); return; }
    const saya = ++pekerjaAktif;
    let sibuk = false;
    const tick = async () => {
        if (saya !== pekerjaAktif) return clearInterval(timer);
        if (sibuk) return;
        sibuk = true;
        try { await kerjakan(sock); } catch (e) { console.warn('[outbox-simab]', e.message); } finally { sibuk = false; }
    };
    const timer = setInterval(tick, JEDA_MS);
    console.log('[outbox-simab] pengirim antrean WA SiMAB aktif');
}

// ---- Pemantau percakapan (mini WhatsApp superadmin) ----
// catatBalasanSimab(sock): (1) catat pesan pribadi masuk dari pegawai terdaftar, (2) catat balasan bot kepada mereka,
// (3) menahan balasan otomatis bot ke nomor yang sedang "didiamkan" superadmin (1 jam atau sampai "bot on").
// Pesan antrean SiMAB (pengingat, OTP) tetap terkirim walau bot didiamkan.
let nomorDikenal = new Set(), nomorMuat = 0, pendengarAktif = 0;
let diamNomor = new Set(), diamMuat = 0;
const lidKeNo = new Map();
const norm = n => { let s = String(n || '').replace(/\D/g, ''); if (s.startsWith('0')) s = '62' + s.slice(1); return s; };
async function muatNomor() {
    if (Date.now() - nomorMuat < 300000) return;
    const d = await rest('pegawai_kontak?select=no_wa&limit=5000');
    nomorDikenal = new Set(d.map(x => norm(x.no_wa))); nomorMuat = Date.now();
}
async function muatDiam() {
    if (Date.now() - diamMuat < 8000) return diamNomor;
    try {
        const d = await rest('wa_bot_diam?select=no_wa&sampai=gt.' + encodeURIComponent(new Date().toISOString()));
        diamNomor = new Set(d.map(x => norm(x.no_wa)));
    } catch (e) { /* gagal baca: pakai data terakhir */ }
    diamMuat = Date.now(); return diamNomor;
}
function noDariJid(jid) {
    const j = String(jid || '');
    if (/@s\.whatsapp\.net$/.test(j)) return norm(j.split('@')[0].split(':')[0]);
    if (/@lid$/.test(j)) return lidKeNo.get(j) || '';
    return '';
}
function teksPesan(m) {
    const x = m.message || {};
    return x.conversation || (x.extendedTextMessage && x.extendedTextMessage.text) || (x.imageMessage && ('[gambar] ' + (x.imageMessage.caption || ''))) ||
        (x.documentMessage && '[dokumen]') || (x.audioMessage && '[pesan suara]') || (x.stickerMessage && '[stiker]') || (x.videoMessage && '[video]') || null;
}
function bungkusKirim(sock) {
    if (sock.__simabBungkus) return;
    sock.__simabBungkus = true;
    const asli = sock.sendMessage.bind(sock);
    sock.__kirimAsli = asli;
    sock.sendMessage = async (jid, isi, opsi) => {
        let no = '', catat = false;
        try {
            no = noDariJid(jid);
            if (no) {
                await muatNomor();
                if (nomorDikenal.has(no)) {
                    if ((await muatDiam()).has(no)) {
                        console.log('[inbox-simab] bot didiamkan superadmin, balasan ke ' + no.slice(0, 4) + '•••' + no.slice(-3) + ' ditahan');
                        return { key: { remoteJid: jid, fromMe: true, id: 'SIMAB-DIAM' }, message: isi, status: 0 };
                    }
                    catat = !!(isi && (isi.text || isi.caption));
                }
            }
        } catch (e) { /* jangan sampai mengganggu bot */ }
        const hasil = await asli(jid, isi, opsi);
        if (catat) rest('wa_inbox', { method: 'POST', body: JSON.stringify({ no_wa: no, pesan: String(isi.text || isi.caption).slice(0, 2000), arah: 'bot' }) }).catch(() => { });
        return hasil;
    };
}
function catatBalasanSimab(sock) {
    if (!URL_ || !KEY) return;
    const saya = ++pendengarAktif;
    bungkusKirim(sock);
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (saya !== pendengarAktif || type !== 'notify') return;
        for (const m of messages || []) {
            try {
                const k = m.key || {};
                if (k.fromMe || !k.remoteJid || !/@(s\.whatsapp\.net|lid)$/.test(k.remoteJid)) continue;   // lewati grup/status
                const jid = /@lid$/.test(k.remoteJid) ? (k.remoteJidAlt || k.senderPn || '') : k.remoteJid;
                const no = norm(String(jid).split('@')[0].split(':')[0]);
                if (!no) continue;
                if (/@lid$/.test(k.remoteJid)) lidKeNo.set(k.remoteJid, no);
                await muatNomor();
                if (!nomorDikenal.has(no)) continue;             // hanya nomor pegawai terdaftar
                const t = teksPesan(m); if (!t) continue;
                await rest('wa_inbox', { method: 'POST', body: JSON.stringify({ no_wa: no, pesan: String(t).slice(0, 2000), arah: 'masuk' }) });
            } catch (e) { console.warn('[inbox-simab]', e.message); }
        }
    });
    console.log('[inbox-simab] pemantau balasan WA SiMAB aktif');
}

module.exports = { mulaiOutboxSimab, catatBalasanSimab };
