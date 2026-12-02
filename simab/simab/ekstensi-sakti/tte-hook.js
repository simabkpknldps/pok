/**
 * tte-hook.js - dunia halaman (world: MAIN) di satu.kemenkeu.go.id.
 * Menangkap berkas PDF hasil TTE ketika tombol "Download" ditekan, apa pun caranya situs menyajikannya
 * (blob + <a download>, window.open, respons fetch/XHR bertipe pdf, atau tautan langsung).
 * Aktif hanya sesudah diminta tte.js lewat window.postMessage({simabTteCmd:'arm'}); di luar itu semua
 * fungsi bawaan browser berjalan seperti biasa. Pesan ke tte.js: { simabTteHook:true, jenis:'pdf'|'url'|'catatan', ... }
 */
(function () {
    'use strict';
    if (window.__simabTteHook) return;
    window.__simabTteHook = true;
    let siaga = false, sudah = false, blokirSampai = 0;
    const blobPerUrl = new Map();
    const pesan = (o) => { try { window.postMessage(Object.assign({ simabTteHook: true }, o), '*'); } catch (e) { } };
    const mencegat = () => siaga || Date.now() < blokirSampai;
    const catat = (t) => { if (siaga) pesan({ jenis: 'catatan', catatan: String(t).slice(0, 300) }); };
    const keBase64 = (blob) => new Promise((ok, gagal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => gagal(r.error); r.readAsDataURL(blob); });

    async function tawarkan(blob, via) {
        if (!siaga || sudah || !blob || !blob.size) return;
        let kepala = ''; try { kepala = await blob.slice(0, 5).text(); } catch (e) { }
        if (kepala.indexOf('%PDF') !== 0) { catat(via + ': berkas ' + (blob.type || '?') + ' ' + blob.size + ' byte, bukan PDF'); return; }
        if (sudah) return; sudah = true; blokirSampai = Date.now() + 6000;
        try { pesan({ jenis: 'pdf', via, base64: await keBase64(blob), ukuran: blob.size }); } catch (e) { sudah = false; catat(via + ': gagal membaca blob ' + e); }
    }
    function cariDiTeks(teks, via) {
        if (!siaga || sudah || !teks) return;
        const t = String(teks).replace(/\\\//g, '/');
        const b = t.match(/JVBERi0[A-Za-z0-9+\/=]{200,}/);
        if (b) { sudah = true; blokirSampai = Date.now() + 6000; pesan({ jenis: 'pdf', via: via + '-base64', base64: b[0], ukuran: Math.round(b[0].length * 0.75) }); return; }
        const u = t.match(/https?:\/\/[^"'\s\\]+\.pdf[^"'\s\\]*/i);
        if (u) pesan({ jenis: 'url', via: via + '-json', url: u[0] });
    }
    function tanganiUrl(h, via) {
        h = String(h || ''); if (!h) return false;
        if (/^blob:/i.test(h)) { const b = blobPerUrl.get(h); if (b) tawarkan(b, via + '-blob'); else catat(via + ': blob tak dikenal'); return true; }
        if (/^data:application\/pdf/i.test(h)) { cariDiTeks(h.replace(/^data:application\/pdf;base64,/i, ''), via); return true; }
        if (/^https?:/i.test(h)) { if (h.split('#')[0] === location.href.split('#')[0]) return false; catat(via + ': tautan ' + h.slice(0, 160)); pesan({ jenis: 'url', via, url: h }); return true; }
        return false;
    }
    try {
        const oc = URL.createObjectURL;
        URL.createObjectURL = function (obj) {
            const u = oc.apply(this, arguments);
            try { if (obj instanceof Blob) { blobPerUrl.set(u, obj); if (siaga) { if (/pdf/i.test(obj.type)) blokirSampai = Date.now() + 6000; tawarkan(obj, 'createObjectURL'); } } } catch (e) { }
            return u;
        };
        const wo = window.open;
        window.open = function (u) {
            if (!mencegat()) return wo.apply(this, arguments);
            const ambil = (v) => { try { tanganiUrl(String(v), 'open'); } catch (e) { } };
            ambil(u);
            const loc = { replace: ambil, assign: ambil, reload() { } };
            Object.defineProperty(loc, 'href', { get() { return ''; }, set: ambil });
            const palsu = { closed: false, close() { }, focus() { }, blur() { }, postMessage() { }, addEventListener() { }, document: { write() { }, writeln() { }, close() { }, open() { }, body: {}, title: '' } };
            Object.defineProperty(palsu, 'location', { get() { return loc; }, set: ambil });
            return palsu;
        };
        const ak = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { try { if (mencegat() && tanganiUrl(this.href, 'a.click')) return; } catch (e) { } return ak.apply(this, arguments); };
        document.addEventListener('click', (e) => {
            try { if (!mencegat()) return; const a = e.target && e.target.closest ? e.target.closest('a[href]') : null; if (a && tanganiUrl(a.href, 'klik-tautan')) e.preventDefault(); } catch (err) { }
        }, true);
        const of = window.fetch;
        window.fetch = function () {
            const p = of.apply(this, arguments);
            if (siaga) {
                let u = ''; try { const a0 = arguments[0]; u = String((a0 && a0.url) || a0); } catch (e) { }
                p.then((res) => { try { periksa(res.clone(), u, 'fetch'); } catch (e) { } }, () => { });
            }
            return p;
        };
        async function periksa(res, u, via) {
            const ct = (res.headers.get('content-type') || '').toLowerCase(), cd = res.headers.get('content-disposition') || '';
            catat(via + ' ' + res.status + ' ' + (ct || '-') + ' ' + u.slice(0, 140));
            if (/pdf|octet-stream|binary|download/.test(ct) || /attachment|\.pdf/i.test(cd)) tawarkan(await res.blob(), via);
            else if (/json|text/.test(ct)) cariDiTeks(await res.text(), via);
        }
        const xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { try { this.__tteU = String(u); } catch (e) { } return xo.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            if (siaga) this.addEventListener('load', () => {
                try {
                    catat('xhr ' + this.status + ' ' + (this.getResponseHeader('content-type') || '-') + ' ' + String(this.__tteU || '').slice(0, 140));
                    const r = this.response;
                    if (r instanceof Blob) tawarkan(r, 'xhr'); else if (r instanceof ArrayBuffer) tawarkan(new Blob([r]), 'xhr');
                    else if (typeof r === 'string') cariDiTeks(r, 'xhr'); else if (r && typeof r === 'object') cariDiTeks(JSON.stringify(r), 'xhr');
                } catch (e) { }
            });
            return xs.apply(this, arguments);
        };
    } catch (e) { }
    // ---- pilih file: cegah jendela pilih-berkas OS, tangkap <input type=file>, lalu isi dari tte.js ----
    let tangkapFile = false, inputFile = null;
    const tangkapInput = (el) => { inputFile = el; pesan({ jenis: 'file-input' }); };
    try {
        const ic = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function () { if (tangkapFile && this.type === 'file') { tangkapInput(this); return; } return ic.apply(this, arguments); };
        if (HTMLInputElement.prototype.showPicker) { const sp = HTMLInputElement.prototype.showPicker; HTMLInputElement.prototype.showPicker = function () { if (tangkapFile && this.type === 'file') { tangkapInput(this); return; } return sp.apply(this, arguments); }; }
        document.addEventListener('click', (e) => { try { const t = e.target; if (tangkapFile && t && t.tagName === 'INPUT' && t.type === 'file') { e.preventDefault(); tangkapInput(t); } } catch (err) { } }, true);
    } catch (e) { }
    function isiFile(m) {
        try {
            if (!inputFile) { pesan({ jenis: 'file-diisi', ok: false, catatan: 'tidak ada kolom file tertangkap' }); return; }
            const s = atob(m.base64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
            const dt = new DataTransfer(); dt.items.add(new File([u], m.nama || 'dokumen.pdf', { type: 'application/pdf' }));
            inputFile.files = dt.files;
            inputFile.dispatchEvent(new Event('input', { bubbles: true })); inputFile.dispatchEvent(new Event('change', { bubbles: true }));
            pesan({ jenis: 'file-diisi', ok: true });
        } catch (err) { pesan({ jenis: 'file-diisi', ok: false, catatan: String(err) }); }
    }
    window.addEventListener('message', (e) => {
        if (e.source !== window) return; const m = e.data;
        if (!m || typeof m.simabTteCmd !== 'string') return;
        if (m.simabTteCmd === 'arm') { siaga = true; sudah = false; blokirSampai = 0; }
        else if (m.simabTteCmd === 'disarm') siaga = false;
        else if (m.simabTteCmd === 'tangkapFile') { tangkapFile = true; inputFile = null; }
        else if (m.simabTteCmd === 'lepasFile') tangkapFile = false;
        else if (m.simabTteCmd === 'isiFile') isiFile(m);
    });
})();
