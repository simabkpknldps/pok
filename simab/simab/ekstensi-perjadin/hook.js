/**
 * hook.js — jalan di DUNIA HALAMAN (world: MAIN) pada satu.kemenkeu.go.id/perjadin2/*
 * -----------------------------------------------------------------------
 * Tugas: menangkap berkas PDF Surat Tugas yang dikeluarkan e-Perjadin saat
 * link Nomor ST diklik, APAPUN cara situs itu menyajikannya:
 *   - blob (URL.createObjectURL) lalu <a download> / window.open
 *   - respons fetch / XHR bertipe pdf (atau JSON berisi base64 PDF)
 *   - tautan langsung (<a href="...pdf">) -> tautannya dilaporkan, PDF-nya
 *     diunduh content script / background
 * Hook HANYA aktif ("siaga") sesudah diminta kirim.js lewat window.postMessage,
 * dan otomatis mati begitu PDF tertangkap atau waktu habis. Di luar itu
 * semua fungsi bawaan browser berjalan seperti biasa.
 * Pesan ke kirim.js: { simabHook:true, id, jenis:'pdf'|'url'|'catatan', ... }
 * -----------------------------------------------------------------------
 */
(function () {
    'use strict';
    if (window.__simabHookPasang) return;
    window.__simabHookPasang = true;

    let siaga = false;
    let idPermintaan = '';
    let sudahKirim = false;
    let blokirSampai = 0;                 // beberapa detik setelah PDF tertangkap, window.open/unduhan susulan ditahan
    const blobPerUrl = new Map();         // blob:... -> Blob (untuk window.open(blobUrl) dan <a href=blob>)

    const pesan = (o) => {
        try { window.postMessage(Object.assign({ simabHook: true, id: idPermintaan }, o), '*'); } catch (e) { /* abaikan */ }
    };
    const mencegat = () => siaga || Date.now() < blokirSampai;
    const catat = (teks) => { if (siaga) pesan({ jenis: 'catatan', catatan: String(teks).slice(0, 300) }); };

    function keBase64(blob) {
        return new Promise((ok, gagal) => {
            const r = new FileReader();
            r.onload = () => ok(String(r.result).split(',')[1] || '');
            r.onerror = () => gagal(r.error);
            r.readAsDataURL(blob);
        });
    }

    // Terima Blob dari sumber mana pun; hanya yang berawalan "%PDF" diteruskan.
    async function tawarkanBlob(blob, via) {
        if (!siaga || sudahKirim || !blob || !blob.size) return;
        let kepala = '';
        try { kepala = await blob.slice(0, 5).text(); } catch (e) { /* abaikan */ }
        if (kepala.indexOf('%PDF') !== 0) { catat(via + ': berkas ' + (blob.type || '?') + ' ' + blob.size + ' byte, bukan PDF'); return; }
        if (sudahKirim) return;
        sudahKirim = true;
        blokirSampai = Date.now() + 6000;
        try { pesan({ jenis: 'pdf', via, base64: await keBase64(blob), ukuran: blob.size }); }
        catch (e) { sudahKirim = false; catat(via + ': gagal membaca blob ' + e); }
    }

    // Cari base64 PDF atau tautan .pdf di dalam teks respons.
    function cariDiTeks(teks, via) {
        if (!siaga || sudahKirim || !teks) return;
        const t = String(teks).replace(/\\\//g, '/');
        const b = t.match(/JVBERi0[A-Za-z0-9+\/=]{200,}/);
        if (b) {
            sudahKirim = true; blokirSampai = Date.now() + 6000;
            pesan({ jenis: 'pdf', via: via + '-base64', base64: b[0], ukuran: Math.round(b[0].length * 0.75) });
            return;
        }
        const u = t.match(/https?:\/\/[^"'\s\\]+\.pdf[^"'\s\\]*/i);
        if (u) { catat(via + ': tautan pdf di respons ' + u[0].slice(0, 160)); pesan({ jenis: 'url', via: via + '-json', url: u[0] }); }
    }

    // Anchor / URL yang akan dibuka halaman. Return true bila ditangani (tidak perlu dibuka).
    function tanganiUrl(h, via) {
        h = String(h || '');
        if (!h) return false;
        if (/^blob:/i.test(h)) { const b = blobPerUrl.get(h); if (b) tawarkanBlob(b, via + '-blob'); else catat(via + ': blob tak dikenal ' + h.slice(0, 80)); return true; }
        if (/^data:application\/pdf/i.test(h)) { cariDiTeks(h, via); return true; }
        if (/^https?:/i.test(h)) {
            if (h.split('#')[0] === location.href.split('#')[0]) return false;      // tautan ke halaman ini sendiri
            catat(via + ': tautan ' + h.slice(0, 160));
            pesan({ jenis: 'url', via, url: h });
            return true;
        }
        return false;
    }

    try {
        // ---- URL.createObjectURL ----
        const oc = URL.createObjectURL;
        URL.createObjectURL = function (obj) {
            const u = oc.apply(this, arguments);
            try {
                if (obj instanceof Blob) {
                    blobPerUrl.set(u, obj);
                    if (siaga) { if (/pdf/i.test(obj.type)) blokirSampai = Date.now() + 6000; tawarkanBlob(obj, 'createObjectURL'); }
                }
            } catch (e) { /* abaikan */ }
            return u;
        };

        // ---- window.open ----
        const wo = window.open;
        window.open = function (u) {
            if (!mencegat()) return wo.apply(this, arguments);
            const ambil = (v) => { try { tanganiUrl(String(v), 'open'); } catch (e) { /* abaikan */ } };
            ambil(u);
            const loc = { replace: ambil, assign: ambil, reload() { } };
            Object.defineProperty(loc, 'href', { get() { return ''; }, set: ambil });
            const palsu = { closed: false, close() { }, focus() { }, blur() { }, postMessage() { }, addEventListener() { },
                document: { write() { }, writeln() { }, close() { }, open() { }, body: {}, title: '' } };
            Object.defineProperty(palsu, 'location', { get() { return loc; }, set: ambil });
            return palsu;
        };

        // ---- <a>.click() dari skrip halaman ----
        const ak = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
            try { if (mencegat() && tanganiUrl(this.href, 'a.click')) return; } catch (e) { /* abaikan */ }
            return ak.apply(this, arguments);
        };

        // ---- klik pada tautan (termasuk klik kita sendiri pada link ST) ----
        document.addEventListener('click', (e) => {
            try {
                if (!mencegat()) return;
                const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
                if (a && tanganiUrl(a.href, 'klik-tautan')) e.preventDefault();
            } catch (err) { /* abaikan */ }
        }, true);

        // ---- fetch ----
        const of = window.fetch;
        window.fetch = function () {
            const p = of.apply(this, arguments);
            if (siaga) {
                let u = '';
                try { const a0 = arguments[0]; u = String((a0 && a0.url) || a0); } catch (e) { /* abaikan */ }
                p.then((res) => { try { periksaRespons(res.clone(), u, 'fetch'); } catch (e) { /* abaikan */ } }, () => { });
            }
            return p;
        };
        async function periksaRespons(res, u, via) {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            const cd = res.headers.get('content-disposition') || '';
            catat(via + ' ' + res.status + ' ' + (ct || '-') + ' ' + u.slice(0, 140));
            if (/pdf|octet-stream|binary|download/.test(ct) || /attachment|\.pdf/i.test(cd)) tawarkanBlob(await res.blob(), via);
            else if (/json|text/.test(ct)) cariDiTeks(await res.text(), via);
        }

        // ---- XMLHttpRequest ----
        const xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { try { this.__simabU = String(u); } catch (e) { /* abaikan */ } return xo.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            if (siaga) {
                this.addEventListener('load', () => {
                    try {
                        const ct = (this.getResponseHeader('content-type') || '').toLowerCase();
                        catat('xhr ' + this.status + ' ' + (ct || '-') + ' ' + String(this.__simabU || '').slice(0, 140));
                        const r = this.response;
                        if (r instanceof Blob) tawarkanBlob(r, 'xhr');
                        else if (r instanceof ArrayBuffer) tawarkanBlob(new Blob([r]), 'xhr');
                        else if (typeof r === 'string') cariDiTeks(r, 'xhr');
                        else if (r && typeof r === 'object') cariDiTeks(JSON.stringify(r), 'xhr');
                    } catch (e) { /* abaikan */ }
                });
            }
            return xs.apply(this, arguments);
        };

        // ---- <iframe>/<embed>/<object> berisi PDF (pop up laporan) ----
        const periksaNode = (n) => {
            try {
                if (!siaga || !n || n.nodeType !== 1) return;
                const el = /^(IFRAME|EMBED|OBJECT)$/.test(n.tagName) ? [n] : [...n.querySelectorAll('iframe,embed,object')];
                el.forEach(x => { const u = x.src || x.data || ''; if (u && !/^about:/i.test(u)) tanganiUrl(u, 'frame'); });
            } catch (e) { /* abaikan */ }
        };
        new MutationObserver((ms) => { if (!siaga) return; ms.forEach(m => { m.addedNodes.forEach(periksaNode); if (m.type === 'attributes') periksaNode(m.target); }); })
            .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data'] });
    } catch (e) { /* hook gagal dipasang: kirim.js akan jatuh ke pilihan manual */ }

    // ---- Perintah dari kirim.js (content script) ----
    window.addEventListener('message', (e) => {
        if (e.source !== window) return;
        const m = e.data;
        if (!m || typeof m.simabCmd !== 'string') return;
        if (m.simabCmd === 'arm') { siaga = true; sudahKirim = false; blokirSampai = 0; idPermintaan = String(m.id || ''); }
        else if (m.simabCmd === 'disarm') { if (String(m.id || '') === idPermintaan) siaga = false; }
        else if (m.simabCmd === 'klik') {
            const el = document.querySelector('[data-simab-klik="' + String(m.id || '').replace(/[^\w-]/g, '') + '"]');
            if (!el) { catat('elemen link ST tidak ditemukan'); return; }
            try { el.click(); } catch (err) { catat('klik gagal: ' + err); }
        }
    });
})();
