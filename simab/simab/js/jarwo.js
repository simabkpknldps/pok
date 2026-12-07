// Jarwo — asisten AI SiMAB (tombol mengambang + panel chat + rekam dari foto/PDF).
// Semua penyimpanan dilakukan di sini (browser) dengan sesi user, setelah user menekan Simpan.
(function () {
  if (window.__jarwoLoaded) return; window.__jarwoLoaded = true;
  const FN = SUPABASE_URL + '/functions/v1/jarwo';
  const MOBILE = !!window.JARWO_KUITANSI_ONLY; // mode SOH (HP): hanya rekam foto kuitansi
  const hist = [];
  let panel, list, input, busy = false;
  const lampir = [];   // gambar yang ditempel & belum dikirim: { file, url, mime, data }
  const MAKS_GAMBAR = 3;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rp = n => 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');

  async function call(body) {
    await waitSupabaseAuthReady();
    const { data } = await sb.auth.getSession();
    const jwt = data?.session?.access_token;
    if (!jwt) throw new Error('Sesi login habis, silakan login ulang.');
    const r = await fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt, apikey: SUPABASE_KEY },
      body: JSON.stringify({ ...body, kantor: getKantorAktif(), tahun: await getTahunAktif() }),
      signal: AbortSignal.timeout(130000)
    }).catch(e => { throw new Error(e.name === 'TimeoutError' ? 'Jarwo terlalu lama menjawab, coba lagi sebentar.' : e.message); });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
    return j;
  }
  window.jarwoCall = call; // dipakai editor Konsep LPT (lpt.js)

  // markdown ringan -> HTML aman (tebal, miring, daftar, tabel sederhana jadi teks)
  // LaTeX sederhana -> teks biasa (cadangan bila AI tetap menulis rumus dengan $...$)
  function tex(t) {
    const unwrap = x => { let o; do { o = x; x = x.replace(/\\(?:text|mathbf|mathrm|textbf|mathit)\{([^{}]*)\}/g, '$1'); } while (x !== o); return x; };
    return String(t || '').replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)/g, (_, a, b, c, d) => {
      let x = unwrap(a || b || c || d || '');
      for (let i = 0; i < 3; i++) x = x.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1) / ($2)');
      return x.replace(/\\times/g, '×').replace(/\\cdot/g, '·').replace(/\\div/g, '÷').replace(/\\approx/g, '≈').replace(/\\(?:leq?|le)\b/g, '≤').replace(/\\(?:geq?|ge)\b/g, '≥').replace(/\\(?:,|;|!|quad|qquad)/g, ' ').replace(/\\%/g, '%').replace(/\\([a-zA-Z]+)/g, '$1').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    });
  }
  function md(t) {
    t = tex(t);
    const inl = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,]|$)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    const out = []; let ul = false;
    const close = () => { if (ul) { out.push('</ul>'); ul = false; } };
    String(t || '').split(/\n/).forEach(line => {
      const m = line.match(/^\s*(?:[*\-•]|\d+[.)])\s+(.*)$/);
      if (m) { if (!ul) { out.push('<ul class="jw-ul">'); ul = true; } out.push('<li>' + inl(m[1]) + '</li>'); return; }
      close();
      if (!line.trim()) { out.push('<div style="height:6px"></div>'); return; }
      const h = line.match(/^#{1,4}\s+(.*)$/);
      out.push(h ? '<div><b>' + inl(h[1]) + '</b></div>' : '<div>' + inl(line) + '</div>');
    });
    close(); return out.join('');
  }

  function bubble(html, who) {
    const d = document.createElement('div');
    d.className = 'jw-b ' + who;
    d.innerHTML = html;
    list.appendChild(d); list.scrollTop = list.scrollHeight;
    return d;
  }

  function build() {
    const st = document.createElement('style');
    st.textContent = `
#jw-fab{position:fixed;right:16px;bottom:16px;z-index:9000;width:56px;height:56px;border-radius:50%;border:0;background:#007aff;color:#fff;font-size:22px;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer}
#jw-panel{position:fixed;right:16px;bottom:84px;z-index:9001;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;font-size:14px}
#jw-panel.open{display:flex}
#jw-head{padding:10px 14px;background:#007aff;color:#fff;font-weight:600;display:flex;justify-content:space-between;align-items:center}
#jw-list{flex:1;overflow:auto;padding:10px;background:#f2f2f7}
.jw-b{max-width:92%;margin:6px 0;padding:8px 11px;border-radius:12px;white-space:pre-wrap;word-break:break-word}
.jw-b.u{background:#007aff;color:#fff;margin-left:auto}
.jw-b.a{background:#fff;color:#111}
.jw-b.card{background:#fff;border:1px solid #c7c7cc;max-width:100%;width:100%;white-space:normal}
.jw-b.card label{display:block;font-size:11px;color:#666;margin-top:6px}
.jw-b.card input,.jw-b.card select{width:100%;border:1px solid #d1d1d6;border-radius:8px;padding:4px 6px;font-size:13px}
.jw-b.card .row{display:flex;gap:6px}.jw-b.card .row>*{flex:1}
.jw-ul{margin:4px 0;padding-left:18px;list-style:disc}.jw-ul li{margin:2px 0}.jw-b code{background:#f2f2f7;padding:0 4px;border-radius:4px}
.jw-b.card button{margin-top:8px;padding:6px 12px;border-radius:8px;border:0;cursor:pointer;font-size:13px}
.jw-ok{background:#34c759;color:#fff}.jw-no{background:#e5e5ea}
#jw-foot{display:flex;gap:6px;padding:8px;border-top:1px solid #e5e5ea}
#jw-foot textarea{resize:none;max-height:110px;line-height:1.35;font-family:inherit;outline:none;overflow-y:auto;flex:1;border:1px solid #d1d1d6;border-radius:18px;padding:7px 12px;font-size:14px}
#jw-foot button{border:0;background:none;font-size:18px;cursor:pointer;color:#007aff}`;
    if (MOBILE) st.textContent += `
#jw-fab{bottom:84px;right:14px;width:52px;height:52px}
#jw-panel{left:8px;right:8px;width:auto;bottom:76px;height:min(70vh,520px)}
#jw-foot #jw-in{font-size:16px}`;
    document.head.appendChild(st);
    const fab = document.createElement('button');
    fab.id = 'jw-fab'; fab.title = 'Jarwo'; fab.innerHTML = '<i class="fa-solid fa-robot"></i>';
    panel = document.createElement('div'); panel.id = 'jw-panel';
    panel.innerHTML = `<div id="jw-head"><span>Jarwo · Asisten SiMAB</span><span id="jw-x" style="cursor:pointer">✕</span></div>
      <div id="jw-list"></div>
      <div id="jw-prev" style="display:none;gap:6px;padding:6px 8px 0;flex-wrap:wrap;border-top:1px solid #e5e5ea"></div>
      <div id="jw-foot"><button id="jw-att" title="Unggah foto/PDF"><i class="fa-solid fa-paperclip"></i></button>
      <textarea id="jw-in" rows="1" placeholder="Tanya Jarwo, unggah dokumen, atau tempel gambar (Ctrl+V)..."></textarea><button id="jw-send"><i class="fa-solid fa-paper-plane"></i></button>
      <input type="file" id="jw-file" accept="image/*,application/pdf" multiple style="display:none"></div>`;
    document.body.append(fab, panel);
    list = panel.querySelector('#jw-list'); input = panel.querySelector('#jw-in');
    const sapa = MOBILE ? 'Halo, saya Jarwo 👋 Tanya apa saja soal anggaran/kegiatan, atau ketuk ikon klip untuk memotret/memilih foto kuitansi, nota, atau bukti bayar. Nanti saya isikan drafnya untuk Anda cek dan simpan.' : null;
    const toggle = () => { if (window.fiturAktif && !window.fiturAktif('jarwo')) return; panel.classList.toggle('open'); if (panel.classList.contains('open')) setTimeout(() => input.focus(), 50); if (panel.classList.contains('open') && !list.children.length) bubble(sapa || 'Halo, saya Jarwo 👋 Tanya apa saja soal anggaran/kegiatan, atau unggah foto/PDF (surat tugas, kuitansi, SPBy/SPM/SP2D) lewat ikon klip untuk direkam.', 'a'); };
    window.toggleJarwo = toggle;
    fab.onclick = toggle;
    panel.querySelector('#jw-x').onclick = () => panel.classList.remove('open');
    panel.querySelector('#jw-send').onclick = send;
    const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; };
    input.oninput = grow;
    input.addEventListener('paste', e => {
      const files = Array.from((e.clipboardData && e.clipboardData.items) || []).filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
      if (!files.length) return;          // teks biasa: biarkan perilaku bawaan
      e.preventDefault();
      files.forEach(tambahLampiran);
    });
    panel.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
    panel.addEventListener('drop', e => {
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter(f => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault(); files.forEach(tambahLampiran);
    });
    input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
    const f = panel.querySelector('#jw-file');
    panel.querySelector('#jw-att').onclick = () => f.click();
    f.onchange = async () => { const fl = Array.from(f.files || []); f.value = ''; if (fl.length) await uploadBanyak(fl); };
  }

  // ---------- gambar yang ditempel ke chat ----------
  function renderLampiran() {
    const bar = panel.querySelector('#jw-prev');
    bar.style.display = lampir.length ? 'flex' : 'none';
    bar.innerHTML = lampir.map((g, i) => `<span style="position:relative;display:inline-block"><img src="${g.url}" style="height:54px;max-width:90px;object-fit:cover;border-radius:8px;border:1px solid #d1d1d6"><span data-x="${i}" style="position:absolute;top:-6px;right:-6px;width:18px;height:18px;border-radius:9px;background:#8e8e93;color:#fff;font-size:11px;line-height:18px;text-align:center;cursor:pointer">✕</span></span>`).join('') +
      `<span style="font-size:11px;color:#8e8e93;align-self:center">${lampir.length ? 'Tulis pertanyaan lalu kirim. Tanpa teks, gambar dibaca sebagai dokumen untuk direkam.' : ''}</span>`;
    bar.querySelectorAll('[data-x]').forEach(x => x.onclick = () => { const g = lampir.splice(Number(x.dataset.x), 1)[0]; if (g) URL.revokeObjectURL(g.url); renderLampiran(); });
  }
  async function tambahLampiran(file) {
    if (lampir.length >= MAKS_GAMBAR) { bubble('Maksimal ' + MAKS_GAMBAR + ' gambar per pesan.', 'a'); return; }
    if (file.size > 10 * 1024 * 1024) { bubble('Gambar terlalu besar (maks 10 MB).', 'a'); return; }
    try {
      const f = await shrink(file);
      lampir.push({ file: f, url: URL.createObjectURL(f), mime: f.type || 'image/jpeg', data: await toB64(f) });
      renderLampiran(); input.focus();
    } catch (e) { bubble('Gambar tidak dapat dibaca: ' + esc(e.message || e), 'a'); }
  }
  function kosongkanLampiran() { lampir.forEach(g => URL.revokeObjectURL(g.url)); lampir.length = 0; renderLampiran(); }

  async function send() {
    const t = input.value.trim(); if (busy) return;
    if (!t && lampir.length) {            // gambar tanpa teks -> baca sebagai dokumen (alur rekam lama)
      const fl = lampir.map(g => g.file); kosongkanLampiran(); uploadBanyak(fl); return;
    }
    if (!t) return;
    const imgs = lampir.map(g => ({ mime: g.mime, data: g.data }));
    const thumbs = lampir.map(g => `<img src="${g.url}" style="max-height:90px;max-width:100%;border-radius:8px;display:block;margin-bottom:4px">`).join('');
    input.value = ''; input.style.height = 'auto'; bubble(thumbs + esc(t), 'u');
    const entri = { role: 'user', content: t }; if (imgs.length) entri.images = imgs; hist.push(entri);
    lampir.length = 0; panel.querySelector('#jw-prev').style.display = 'none';   // URL thumbnail masih dipakai gelembung
    busy = true; const w = bubble('…', 'a');
    try {
      const r = await call({ mode: 'chat', messages: hist });
      if (imgs.length) { delete entri.images; entri.content = t + ' [pengguna melampirkan ' + imgs.length + ' gambar]'; }
      w.innerHTML = md(r.reply || '(kosong)'); hist.push({ role: 'assistant', content: r.reply });
      (r.lampiran || []).forEach(addFileCard);
      (r.gambar || []).forEach(addImageCard);
      (r.draf || []).forEach(drafCard);
    }
    catch (e) { w.textContent = 'Maaf: ' + e.message; if (imgs.length) delete entri.images; }
    busy = false;
  }

  // ---------- unduh Excel / PDF dari tabel hasil Jarwo ----------
  const slug = t => String(t || 'laporan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'laporan';
  function addImageCard(g) {
    const src = 'data:' + g.mime + ';base64,' + g.data;
    const ext = g.mime.includes('png') ? 'png' : 'jpg', nama = 'jarwo-' + Date.now() + '.' + ext;
    const c = bubble(`<img src="${src}" alt="Gambar buatan Jarwo" style="max-width:100%;border-radius:10px;display:block"><div style="margin-top:6px"><button class="jw-ok" data-f="dl">⬇ Unduh / simpan gambar</button></div>`, 'card');
    c.querySelector('[data-f=dl]').onclick = async () => {
      const bin = atob(g.data), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: g.mime }), file = new File([blob], nama, { type: g.mime });
      // PWA/HP: lembar bagikan (ada "Simpan Gambar"); desktop: unduh biasa
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    list.scrollTop = list.scrollHeight; return c;
  }
  function addFileCard(t) {
    const c = bubble(`<b>📄 ${esc(t.judul)}</b><div style="font-size:12px;color:#555">${esc(t.meta || '')} · ${t.baris.length} baris</div>
      <div style="margin-top:6px"><button class="jw-ok" data-f="xlsx">⬇ Excel</button> <button class="jw-ok" data-f="pdf" style="background:#007aff">⬇ PDF</button></div>`, 'card');
    c.querySelector('[data-f=xlsx]').onclick = () => unduhExcel(t);
    c.querySelector('[data-f=pdf]').onclick = e => unduhPdf(t, e.target);
  }
  function unduhExcel(t) {
    if (!window.XLSX) { alert('Library Excel belum termuat.'); return; }
    const aoa = [[t.judul], [t.meta || ''], [], t.kolom, ...t.baris];
    if (t.total) aoa.push(t.total);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = t.kolom.map((k, i) => ({ wch: Math.min(60, Math.max(String(k).length + 2, ...t.baris.slice(0, 200).map(r => String(r[i] ?? '').length + 2))) }));
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, t.kolom.length - 1) } }];
    const rng = XLSX.utils.decode_range(ws['!ref']);
    for (let R = 4; R <= rng.e.r; R++) for (let C = 0; C <= rng.e.c; C++) { const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]; if (cell && cell.t === 'n') cell.z = '#,##0'; }
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
    XLSX.writeFile(wb, slug(t.judul) + '.xlsx');
  }
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat ' + src)); document.head.appendChild(s); }); }
  async function unduhPdf(t, btn) {
    const old = btn.textContent; btn.textContent = '…'; btn.disabled = true;
    try {
      if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
      if (!(window.jspdf && window.jspdf.jsPDF.API.autoTable)) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js');
      const doc = new window.jspdf.jsPDF({ orientation: t.kolom.length > 5 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
      doc.setFontSize(13); doc.text(String(t.judul), 40, 38);
      doc.setFontSize(9); doc.text(String(t.meta || '') + ' · dicetak ' + new Date().toLocaleDateString('id-ID'), 40, 54);
      const fmt = v => typeof v === 'number' ? v.toLocaleString('id-ID') : String(v ?? '');
      const numCols = {}; t.kolom.forEach((k, i) => { if (t.baris.some(r => typeof r[i] === 'number')) numCols[i] = { halign: 'right' }; });
      doc.autoTable({ startY: 66, head: [t.kolom], body: t.baris.map(r => r.map(fmt)), foot: t.total ? [t.total.map(fmt)] : undefined,
        styles: { fontSize: 7.5, cellPadding: 3 }, headStyles: { fillColor: [0, 122, 255] }, footStyles: { fillColor: [235, 235, 240], textColor: 20, fontStyle: 'bold' }, columnStyles: numCols,
        didDrawPage: () => { doc.setFontSize(8); doc.text('Halaman ' + doc.internal.getNumberOfPages(), doc.internal.pageSize.getWidth() - 80, doc.internal.pageSize.getHeight() - 20); } });
      doc.save(slug(t.judul) + '.pdf');
    } catch (e) { alert('Gagal membuat PDF: ' + e.message); }
    btn.textContent = old; btn.disabled = false;
  }

  function toB64(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
  }
  // kecilkan foto agar upload ringan
  async function shrink(file) {
    if (!file.type.startsWith('image/')) return file;
    const bmp = await createImageBitmap(file); const s = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = bmp.width * s; c.height = bmp.height * s;
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(new File([b], 'foto.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.85));
  }

  // Beberapa file/foto sekaligus: digabung jadi satu PDF dulu, lalu dibaca dan direkam sebagai satu dokumen.
  async function uploadBanyak(files) {
    if (files.length === 1) return upload(files[0]);
    if (busy) return;
    if (!window.kuitansiGabung) { bubble('Penggabung PDF belum siap, muat ulang halaman.', 'a'); return; }
    bubble('📎 ' + files.length + ' file: ' + files.map(f => esc(f.name)).join(', '), 'u');
    const w = bubble('Menggabungkan ' + files.length + ' file jadi satu PDF…', 'a');
    try { const pdf = await window.kuitansiGabung(files); w.remove(); await upload(pdf, true); }
    catch (e) { w.textContent = 'Gagal menggabungkan: ' + e.message; }
  }

  async function upload(file, tanpaGema) {
    if (busy) return;
    if (file.size > 10 * 1024 * 1024) { bubble('File terlalu besar (maks 10 MB).', 'a'); return; }
    if (!tanpaGema) bubble('📎 ' + esc(file.name), 'u'); busy = true; const w = bubble('Membaca dokumen…', 'a');
    try {
      const f = await shrink(file);
      const r = await call({ mode: 'extract', file: { mime: f.type, data: await toB64(f) }, hint: MOBILE ? 'kuitansi' : input.value.trim() });
      w.remove(); r.draft._file = file; drafCard(r.draft);
    } catch (e) { w.textContent = 'Gagal membaca dokumen: ' + e.message; }
    busy = false;
  }

  const field = (l, id, v, type) => `<label>${l}</label><input id="${id}" type="${type || 'text'}" value="${esc(v)}">`;

  function drafCard(d) {
    const jenis = d.jenis || 'lainnya';
    const c = bubble('', 'card'); const id = 'jw' + Date.now();
    const makOpts = (d.saran_mak || []).map(m => `<option value="${esc(m.kode)}">${esc(m.kode)} — ${esc(m.uraian || '')} (${esc(m.sd || '')})</option>`).join('');
    const makField = () => `<label>MAK</label><input id="${id}mkq" placeholder="Cari MAK: ketik kode atau uraian (mis. 521811, printer)" autocomplete="off"><select id="${id}mk" size="5" style="margin-top:4px;height:auto">${makOpts}</select><div id="${id}mkinfo" style="font-size:11px;color:#666"></div>`;
    const head = `<b>Draft: ${{ surat_tugas: 'Surat Tugas / ND', kuitansi: 'Kuitansi / Nota', spby_spm_sp2d: 'SPBy / SPM / SP2D', lainnya: 'Dokumen lain' }[jenis] || jenis}</b><div style="font-size:12px;color:#555">${esc(d.ringkasan || '')}</div>`;
    const warn = d.catatan ? `<div style="font-size:12px;color:#b45309;margin-top:4px">⚠ ${esc(d.catatan)}</div>` : '';
    if (MOBILE && jenis !== 'kuitansi') { c.innerHTML = head + warn + '<div style="margin-top:6px;font-size:12px">Di aplikasi HP ini Jarwo hanya merekam kuitansi/nota/bukti bayar. Untuk dokumen jenis ini, gunakan SiMAB versi web.</div>'; return; }
    if (jenis === 'lainnya') { c.innerHTML = head + warn + '<div style="margin-top:6px;font-size:12px">Jenis dokumen ini belum bisa direkam otomatis. Silakan bertanya soal isinya lewat chat.</div>'; return; }

    let body = '';
    if (jenis === 'surat_tugas') {
      body = field('Uraian (No. ST)', id + 'ur', d.nomor_dokumen || d.uraian) + `<div id="${id}dup"></div>` + field('Tujuan (kabupaten/kota)', id + 'tj', String(d.tujuan || '').split(',')[0].replace(/^\s*(kabupaten|kab\.?|kota)\s+/i, '').trim()) + field('Tgl ST', id + 'st', tglDokumen(d), 'date') +
        `<div class="row"><div>${field('Mulai', id + 'm', d.tgl_mulai, 'date')}</div><div>${field('Selesai', id + 's', d.tgl_selesai, 'date')}</div></div>` +
        makField() +
        '<label>Pelaksana</label>' + (d.pelaksana || []).map((p, i) =>
          `<div class="row"><input data-p="${i}" data-f="nama" value="${esc(p.cocok || p.nama)}" title="${p.cocok ? 'cocok dengan pegawai' : 'tidak cocok dgn pegawai'}"><input data-p="${i}" data-f="jumlah" type="number" value="${p.jumlah || 0}">${p.cocok ? '' : '<span title="Tidak ditemukan di daftar pegawai">⚠</span>'}</div>${p.hitung ? `<div style="font-size:11px;color:#666;margin:-2px 0 4px">${esc(p.hitung)}</div>` : ''}`).join('') +
        (d.uang_harian ? `<div style="font-size:11px;color:#0f766e;margin-top:4px">Uang harian dihitung otomatis: ${esc(d.uang_harian.provinsi)}, ${esc(d.uang_harian.jenis)}, ${rp(d.uang_harian.tarif)}/hari × ${d.uang_harian.hari} hari (SBM ${esc(d.uang_harian.sumber)}). PNS 100%, PPNPN 50%. Mohon dicek sebelum Simpan.</div>` : '');
    } else if (jenis === 'kuitansi') {
      body = field('Uraian', id + 'ur', d.uraian) + field('Penyedia / Rekanan', id + 'pv', d.rekanan_cocok || d.penyedia) +
        (d.penyedia && !d.rekanan_cocok ? '<div style="font-size:11px;color:#b45309">⚠ Belum ada di Referensi › Rekanan (nama dicatat apa adanya)</div>' : '') +
        field('No. SPBy SAKTI (bila sudah ada, mis. 1052)', id + 'sb', '') +
        (MOBILE || !window.saktiPref ? '' : `<label>Jenis Perintah Bayar (SAKTI)</label><select id="${id}jn"><option value="UP"${window.saktiPref.jenis() === 'UP' ? ' selected' : ''}>UP</option><option value="TUP"${window.saktiPref.jenis() === 'TUP' ? ' selected' : ''}>TUP</option></select>`) +
        field('Jumlah', id + 'jm', d.jumlah_total, 'number') +
        `<div class="row"><div>${field('Tgl kuitansi/nota', id + 'tk', d.tanggal_dokumen || d.tgl_bayar, 'date')}</div><div>${field('Tgl bayar', id + 'tb', d.tgl_bayar || d.tanggal_dokumen, 'date')}</div></div>` +
        `<label>Lokasi</label><input id="${id}lk" value="${esc(String(d.tujuan || '').split(',')[0])}" placeholder="Ketik lokasi atau pilih di bawah"><select id="${id}lks" style="margin-top:4px"><option value="">— pilih lokasi yang pernah dipakai —</option></select>` +
        makField() +
        (MOBILE ? '' : `<div id="${id}exw"></div><button type="button" class="jw-no" id="${id}exadd" style="margin-top:6px">+ Tambah detail dalam SPBy ini</button><div id="${id}extot" style="font-size:12px;color:#0f766e;margin-top:4px"></div><div id="${id}pjk"></div>`);
    } else {
      body = field('No. SPM', id + 'spm', d.nomor_spm) + field('Tgl SP2D', id + 'sp', d.tgl_sp2d, 'date') + field('Tgl Bayar', id + 'tb', d.tgl_bayar || d.tgl_sp2d, 'date') +
        field('Cari kegiatan (nama/uraian)', id + 'q', (d.pelaksana?.[0]?.nama) || d.uraian || '') + '<button class="jw-no" id="' + id + 'cari">Cari</button><div id="' + id + 'hasil" style="font-size:12px"></div>';
    }
    c.innerHTML = head + warn + body + `<div><button class="jw-ok" id="${id}ok">Simpan</button> <button class="jw-no" id="${id}no">Batal</button></div>`;
    c.querySelector('#' + id + 'no').onclick = () => c.remove();
    const v = k => c.querySelector('#' + id + k)?.value ?? '';
    if (jenis === 'surat_tugas') {
      const dupEl = c.querySelector('#' + id + 'dup'), urEl = c.querySelector('#' + id + 'ur');
      const tampil = async () => {
        const r = await cekSTGanda(urEl.value);
        dupEl.innerHTML = r.length ? `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;padding:6px 8px;font-size:12px;margin:4px 0">⚠ Nomor ST ini sudah ada di ${r.length} kegiatan (${esc(r.slice(0, 3).map(x => x.pelaksana).join(', '))}${r.length > 3 ? ', …' : ''}). Pastikan bukan duplikat.</div>` : '';
      };
      tampil(); urEl.addEventListener('change', tampil);
    }
    const lks = c.querySelector('#' + id + 'lks');
    if (lks) {
      lks.onchange = () => { if (lks.value) c.querySelector('#' + id + 'lk').value = lks.value; };
      (async () => { try {
        await waitSupabaseAuthReady();
        const { data } = await sb.from('kegiatan').select('tujuan').eq('kantor_id', getKantorAktif()).eq('tahun', await getTahunAktif()).neq('tujuan', '').limit(1000);
        const set = new Set(['Kota Denpasar', 'Kabupaten Badung', 'Kabupaten Gianyar', 'Kabupaten Tabanan', 'Kabupaten Buleleng', 'Kabupaten Klungkung', 'Kabupaten Bangli', 'Kabupaten Karangasem', 'Kabupaten Jembrana']);
        (data || []).forEach(r => { const t = String(r.tujuan || '').trim(); if (t) set.add(t); });
        [...set].sort((a, b) => a.localeCompare(b, 'id')).forEach(t => { const o = document.createElement('option'); o.value = t; o.textContent = t; lks.appendChild(o); });
      } catch (_) {} })();
    }
    const mkSel = c.querySelector('#' + id + 'mk');
    if (mkSel) (async () => {
      const q0 = c.querySelector('#' + id + 'mkq'), info = c.querySelector('#' + id + 'mkinfo');
      let all = [];
      const saran = (d.saran_mak || []).map(m => ({ kode: m.kode, uraian: m.uraian, sd: m.sd }));
      const akunHint = String(d.mak_petunjuk || '').replace(/\D/g, '').slice(-6);
      const draw = q => {
        const t = String(q || '').toLowerCase().trim();
        let rows = t ? all.filter(r => (r.kode + ' ' + (r.uraian || '')).toLowerCase().includes(t)) : (saran.length ? saran : all);
        const cur = mkSel.value; const shown = rows.slice(0, 60);
        mkSel.innerHTML = shown.map(r => `<option value="${esc(r.kode)}">${esc(r.kode)} — ${esc((r.uraian || '').slice(0, 70))}${r.sd ? ' (' + esc(r.sd) + ')' : ''}</option>`).join('');
        if (shown.some(r => r.kode === cur)) mkSel.value = cur; else if (shown.length) mkSel.selectedIndex = 0;
        info.textContent = shown.length ? (rows.length > 60 ? 'Menampilkan 60 dari ' + rows.length + ' — persempit pencarian.' : shown.length + ' pilihan.') : 'Tidak ada MAK yang cocok.';
      };
      // Uraian otomatis mengikuti MAK: "Belanja barang|modal berupa <nama POK> berupa <keterangan kuitansi>"
      const urEl = c.querySelector('#' + id + 'ur');
      const ket0 = String(d.uraian || '').trim();
      const ket = ket0.replace(/^\s*belanja\s+(barang|modal|jasa|perjalanan dinas)\s*(untuk|berupa)?\s*/i, '').trim();
      let terakhirAuto = null;
      const cacheAkun = {};
      const namaAkunDari = async (kode) => {      // nama akun = baris POK level akun (6 segmen pertama kode)
        const kunci = String(kode).split('.').slice(0, 6).join('.');
        const ada = all.concat(saran).find(x => x.kode === kunci && String(x.uraian || '').trim());
        if (ada) return String(ada.uraian).trim();
        if (cacheAkun[kunci] !== undefined) return cacheAkun[kunci];
        let nama = '';
        try { await waitSupabaseAuthReady(); const { data } = await sb.from('pok').select('uraian').eq('kantor_id', getKantorAktif()).eq('tahun', await getTahunAktif()).eq('kode', kunci).limit(1); nama = (data && data[0] && data[0].uraian || '').trim(); } catch (_) { }
        cacheAkun[kunci] = nama; return nama;
      };
      let nomorSusun = 0;
      const susunUraian = async () => {
        if (!urEl) return;
        const kode = mkSel.value, saya = ++nomorSusun;
        const akun = (String(kode).match(/\d{6}/) || [''])[0];
        const awal = /^52/.test(akun) ? 'Belanja barang' : /^53/.test(akun) ? 'Belanja modal' : '';
        if (!awal || !kode) return;
        const nama = await namaAkunDari(kode);
        if (!nama || saya !== nomorSusun) return;                                   // MAK berganti lagi saat menunggu
        const sekarang = urEl.value.trim();
        if (sekarang && sekarang !== terakhirAuto && sekarang !== ket0) return;   // sudah Anda ubah sendiri: jangan ditimpa
        const kecil = (awal + ' berupa ' + nama + (ket ? ' berupa ' + ket : '')).toLowerCase();
        const baru = kecil.charAt(0).toUpperCase() + kecil.slice(1);   // huruf besar hanya di awal kalimat
        urEl.value = baru; terakhirAuto = baru;
      };
      mkSel.addEventListener('change', susunUraian);
      q0.oninput = () => { draw(q0.value); susunUraian(); };
      // ---- Detail tambahan dalam satu SPBy (harus satu akun yang sama dengan MAK di atas) ----
      const exw = c.querySelector('#' + id + 'exw'), exadd = c.querySelector('#' + id + 'exadd'), extot = c.querySelector('#' + id + 'extot'), jmEl = c.querySelector('#' + id + 'jm');
      if (exw && exadd) {
        const akunPrimer = () => (String(mkSel.value).match(/\d{6}/) || [''])[0];
        const opsiEx = () => { const a = akunPrimer(); return all.filter(r => { const g = String(r.kode).split('.'); return g.length === 7 && g[5] === a; }); };
        const isiOpsi = (sel) => {
          const cur = sel.value, ops = opsiEx();
          sel.innerHTML = ops.map(r => `<option value="${esc(r.kode)}">${esc(r.kode)} — ${esc((r.uraian || '').slice(0, 70))}${r.sd ? ' (' + esc(r.sd) + ')' : ''}</option>`).join('') || '<option value="">(tidak ada detail lain pada akun ini)</option>';
          if (cur && ops.some(r => r.kode === cur)) sel.value = cur;
        };
        const hitung = () => {
          const ex = [...exw.querySelectorAll('[data-ex]')];
          const total = Number(jmEl && jmEl.value) || 0;
          const pertama = total - ex.reduce((t, e) => t + (Number(e.querySelector('[data-exjm]').value) || 0), 0);
          extot.textContent = ex.length ? 'Satu SPBy memuat ' + (ex.length + 1) + ' detail · total ' + rp(total) + ' (Jumlah di atas = total kuitansi) · detail pertama ' + rp(pertama) + (pertama <= 0 ? ' — terlalu kecil, periksa jumlah detail lain' : '') : '';
        };
        exadd.onclick = () => {
          if (!akunPrimer()) { alert('Pilih MAK detail pertama dulu.'); return; }
          const w = document.createElement('div'); w.setAttribute('data-ex', '1'); w.style.cssText = 'border:1px dashed #c7c7cc;border-radius:8px;padding:2px 8px 8px;margin-top:6px';
          w.innerHTML = '<label>Detail tambahan (akun sama)</label><select data-exmak></select><div class="row"><div><input data-exjm type="number" placeholder="Jumlah"></div><div style="flex:0 0 auto"><button type="button" class="jw-no" data-exdel style="margin-top:4px">Hapus</button></div></div>';
          exw.appendChild(w);
          const sel = w.querySelector('[data-exmak]'); isiOpsi(sel);
          const dipakai = new Set([mkSel.value, ...[...exw.querySelectorAll('[data-exmak]')].filter(x => x !== sel).map(x => x.value)]);
          const bebas = [...sel.options].find(o => o.value && !dipakai.has(o.value)); if (bebas) sel.value = bebas.value;
          w.querySelector('[data-exjm]').oninput = hitung; w.querySelector('[data-exdel]').onclick = () => { w.remove(); hitung(); };
          hitung();
        };
        mkSel.addEventListener('change', () => { exw.querySelectorAll('[data-exmak]').forEach(isiOpsi); });
        if (jmEl) jmEl.addEventListener('input', hitung);
      }
      {   // Potongan pajak (opsional): ikut terekam ke SAKTI bersama SPBy
        const ph = c.querySelector('#' + id + 'pjk');
        if (ph && window.saktiBlokPajak) {
          const totalSemua = () => (Number(jmEl && jmEl.value) || 0) + (exw ? [...exw.querySelectorAll('[data-exjm]')].reduce((t, e) => t + (Number(e.value) || 0), 0) : 0);
          const bp = window.saktiBlokPajak(totalSemua); ph.innerHTML = bp.html; bp.pasang(ph); c.__pajak = { bp, ph };
        }
      }
      draw('');
      try {
        await waitSupabaseAuthReady();
        const { data } = await sb.from('pok').select('kode,uraian,sd').eq('kantor_id', getKantorAktif()).eq('tahun', await getTahunAktif()).limit(1000);
        all = data || [];
        c.__pokUraian = Object.fromEntries(all.map(x => [x.kode, x.uraian])); c.__pokSd = Object.fromEntries(all.map(x => [x.kode, x.sd]));
        if (!saran.length && akunHint.length === 6) q0.value = akunHint;
        draw(q0.value);
      } catch (_) { info.textContent = 'Daftar MAK belum bisa dimuat.'; }
    })();
    if (jenis === 'spby_spm_sp2d') c.querySelector('#' + id + 'cari').onclick = async () => {
      const k = v('q').trim(); const box = c.querySelector('#' + id + 'hasil');
      const { data } = await sb.from('kegiatan').select('id,mak,uraian,pelaksana,jumlah,status').eq('kantor_id', getKantorAktif()).eq('tahun', await getTahunAktif())
        .or(`pelaksana.ilike.%${k}%,uraian.ilike.%${k}%`).limit(10);
      box.innerHTML = (data || []).map(r => `<label style="display:block"><input type="radio" name="${id}t" value="${r.id}"> ${esc(r.pelaksana)} — ${esc((r.uraian || '').slice(0, 50))} (${rp(r.jumlah)}, ${esc(r.status)})</label>`).join('') || 'Tidak ada yang cocok.';
    };
    c.querySelector('#' + id + 'ok').onclick = async function () {
      this.disabled = true;
      try { if (jenis === 'surat_tugas') { const dup = await cekSTGanda(v('ur')); if (dup.length && !confirm('Nomor ST "' + v('ur') + '" sudah tercatat di ' + dup.length + ' kegiatan (' + dup.slice(0, 3).map(x => x.pelaksana).join(', ') + '). Tetap simpan?')) { this.disabled = false; return; } } const ring = ringkasan(jenis, c, id, v); await simpan(jenis, c, id, v, d); c.innerHTML = '<b>✅ Tersimpan.</b>' + ring + (d._stOk ? '<div style="font-size:12px;color:#166534;margin-top:4px">📎 PDF ST tersimpan di Google Drive (bisa dibuka dari uraian di halaman Kegiatan).</div>' : '') + (d._stGagal ? '<div style="font-size:12px;color:#b45309;margin-top:4px">⚠ Kegiatan tersimpan, tetapi PDF ST belum terunggah ke Drive: ' + esc(d._stGagal) + '</div>' : '') + (d._kuitOk ? '<div style="font-size:12px;color:#166534;margin-top:4px">📎 Kuitansi tersimpan di Google Drive dan tertaut ke kegiatan (tombol Dokumen PDF).</div>' : '') + (d._kuitGagal ? '<div style="font-size:12px;color:#b45309;margin-top:4px">⚠ Kegiatan tersimpan, tetapi kuitansi belum terunggah ke Drive: ' + esc(d._kuitGagal) + ' (bisa diunggah ulang lewat Dokumen PDF).</div>' : ''); c.querySelectorAll('a[data-q]').forEach(a => { a.onclick = e => { e.preventDefault(); bukaCari(a.dataset.q); }; }); if (window.kgLoadData) try { kgLoadData(true); } catch (_) {} if (d._sakti && window.saktiAutoKirim) window.saktiAutoKirim(d._sakti, c); }
      catch (e) { alert('Gagal menyimpan: ' + e.message); this.disabled = false; }
    };
  }

  // buka pencarian di aplikasi (web: Daftar Kegiatan; SOH di HP: tab Cari) dengan kata kunci terisi
  async function bukaCari(q) {
    panel.classList.remove('open');
    try {
      if (document.getElementById('ds-searchInput') && typeof dsSwitchTab === 'function') {
        dsSwitchTab('home'); document.getElementById('ds-searchInput').value = q;
        try { await window.runSearch?.(); } catch (_) {}
        return;
      }
      if (typeof navigate === 'function') {
        await navigate('kegiatan');
        for (let i = 0; i < 40 && !document.getElementById('kg-searchBox'); i++) await new Promise(r => setTimeout(r, 100));
        const box = document.getElementById('kg-searchBox');
        if (box) { box.value = q; document.getElementById('kg-btnSearch')?.click(); }
      }
    } catch (e) { console.warn('bukaCari', e); }
  }

  // cek nomor ST yang sama sudah tercatat di kegiatan (kantor aktif, semua tahun/RLS)
  async function cekSTGanda(no) {
    const t = String(no || '').trim();
    if (t.length < 5) return [];
    try {
      await waitSupabaseAuthReady();
      const { data } = await sb.from('kegiatan').select('id,uraian,pelaksana,tgl_mulai,jumlah,status')
        .eq('kantor_id', getKantorAktif()).ilike('uraian', '%' + t.replace(/[%_,()]/g, ' ').trim() + '%').limit(8);
      return data || [];
    } catch (_) { return []; }
  }

  // ringkasan data yang baru disimpan (diambil dari isian kartu sebelum disimpan)
  function ringkasan(jenis, c, id, v) {
    const tg = x => { const m = String(x || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : (x || '-'); };
    const baris = (k, val, link) => `<tr><td style="color:#666;padding:1px 8px 1px 0;vertical-align:top;white-space:nowrap">${k}</td><td>${link && val ? `<a href="#" data-q="${esc(val)}" style="color:#007aff;text-decoration:underline" title="Buka di pencarian">${esc(val)}</a>` : esc(val || '-')}</td></tr>`;
    let rows = '', extra = '';
    if (jenis === 'surat_tugas') {
      const pel = [...c.querySelectorAll('[data-f="nama"]')].map(el => ({ n: el.value.trim(), j: Number(c.querySelector(`[data-p="${el.dataset.p}"][data-f="jumlah"]`).value) || 0 })).filter(p => p.n);
      const tot = pel.reduce((t, p) => t + p.j, 0);
      rows = baris('No. ST', v('ur'), true) + baris('Tujuan', v('tj')) + baris('Tgl ST', tg(v('st'))) + baris('Pelaksanaan', tg(v('m')) + ' s.d. ' + tg(v('s'))) + baris('MAK', v('mk'));
      extra = '<div style="margin-top:4px;color:#666">Pelaksana</div>' + pel.map(p => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(p.n)}</span><span>${rp(p.j)}</span></div>`).join('') +
        `<div style="display:flex;justify-content:space-between;gap:8px;border-top:1px solid #e5e5ea;margin-top:3px;padding-top:3px"><b>Total (${pel.length} kegiatan)</b><b>${rp(tot)}</b></div>`;
    } else if (jenis === 'kuitansi') {
      rows = baris('Uraian', v('ur'), true) + baris('Penyedia', v('pv')) + baris('Jumlah', rp(v('jm'))) + baris('Tgl kuitansi', tg(v('tk'))) + baris('Tgl bayar', tg(v('tb'))) + baris('Lokasi', v('lk')) + baris('MAK', v('mk'));
      const exs = [...c.querySelectorAll('[data-ex]')].map(e => ({ m: e.querySelector('[data-exmak]').value, j: Number(e.querySelector('[data-exjm]').value) || 0 }));
      if (exs.length) {
        const tot = Number(v('jm')) || 0;
        const pertamaJ = tot - exs.reduce((t, x) => t + x.j, 0);   // Jumlah di atas = total kuitansi; detail pertama = sisanya
        extra = '<div style="margin-top:4px;color:#666">Satu SPBy, ' + (exs.length + 1) + ' detail</div>' + [{ m: v('mk'), j: pertamaJ }].concat(exs).map(x => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(x.m)}</span><span>${rp(x.j)}</span></div>`).join('') +
          `<div style="display:flex;justify-content:space-between;gap:8px;border-top:1px solid #e5e5ea;margin-top:3px;padding-top:3px"><b>Total</b><b>${rp(tot)}</b></div>`;
      }
    } else {
      const sel = c.querySelector(`input[name="${id}t"]:checked`);
      rows = baris('Kegiatan', (sel?.parentElement?.textContent || '').trim()) + baris('No. SPM', v('spm')) + baris('Tgl SP2D', tg(v('sp'))) + baris('Tgl bayar', tg(v('tb')));
    }
    return `<table style="font-size:12px;margin-top:6px;border-collapse:collapse">${rows}</table>${extra}`;
  }

  // Tanggal surat: pakai hasil bacaan; bila kosong, coba cari tanggal Indonesia ("12 November 2026") di nomor/uraian/ringkasan.
  function tglDokumen(d) {
    if (d.tanggal_dokumen && /^\d{4}-\d{2}-\d{2}$/.test(d.tanggal_dokumen)) return d.tanggal_dokumen;
    const BLN = ['januari','februari','maret','april','mei','juni','juli','agustus','september','oktober','november','desember'];
    const m = String([d.ringkasan, d.uraian, d.nomor_dokumen].join(' ')).toLowerCase().match(/(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})/);
    if (!m) return '';
    return m[3] + '-' + String(BLN.indexOf(m[2]) + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
  }

  async function simpan(jenis, c, id, v, d) {
    await waitSupabaseAuthReady();
    const kantor = getKantorAktif(), tahun = await getTahunAktif();
    const user = localStorage.getItem('nama') || '';
    const today = new Date().toISOString().split('T')[0];
    if (jenis === 'surat_tugas') {
      const mak = v('mk').trim(); if (!mak) throw new Error('MAK wajib diisi');
      const rows = [...c.querySelectorAll('[data-f="nama"]')].map(el => ({ nama: el.value.trim(), jumlah: Number(c.querySelector(`[data-p="${el.dataset.p}"][data-f="jumlah"]`).value) || 0 })).filter(p => p.nama);
      if (!rows.length) throw new Error('Pelaksana kosong');
      const lpt = /52411[13]/.test(mak);
      const ins = rows.map(p => ({
        id: kgGenerateRandomId(10), mak, uraian: v('ur'), pelaksana: p.nama, tujuan: v('tj'),
        tgl_st: normDate(v('st')), tgl_mulai: normDate(v('m')), tgl_selesai: normDate(v('s')), tgl_lpt: null, tgl_bayar: null,
        jumlah: p.jumlah, user, status: kgComputeStatus(v('m'), '', '', ''), tgl_sp2d: null, nomor_spm: '', dokumen_link: '', spby_link: '',
        tgl_rekam: normDate(today), perbantuan: false, kantor_id: kantor, tahun
      }));
      const { error } = await sb.from('kegiatan').insert(ins); if (error) throw new Error(error.message);
      void lpt;
      // MAK perjadin + PDF ST yang diunggah -> simpan juga ke Google Drive; tautannya masuk kolom st_link.
      if (lpt && d._file && window.stUploadFile && (d._file.type === 'application/pdf' || /\.pdf$/i.test(d._file.name || ''))) {
        try {
          const link = await window.stUploadFile(d._file, { id: ins[0].id, uraian: v('ur') });
          await window.stSimpanLink(ins.map(x => x.id), link);
          d._stOk = true;
        } catch (e) { d._stGagal = e.message || String(e); }
      }
    } else if (jenis === 'kuitansi') {
      const mak = v('mk').trim(); if (!mak) throw new Error('MAK wajib diisi');
      let potongan = []; if (c.__pajak) { const pb = c.__pajak.bp.baca(c.__pajak.ph); if (pb.galat) throw new Error(pb.galat); potongan = pb.potongan; }
      if (/52411[13]/.test(mak)) throw new Error('MAK perjadin (524111/524113) direkam lewat Surat Tugas.');
      const tb = v('tb') || v('tk') || today, tk = v('tk') || tb;
      // Nomor SPBy (dari SAKTI) ditulis di awal uraian: "(SPBy-1052) Belanja ..."
      let urKu = v('ur').trim(); const noSpby = v('sb').replace(/\D/g, '');
      if (noSpby && !/SPBy-\d+/i.test(urKu)) urKu = '(SPBy-' + noSpby + ') ' + urKu;
      const idKu = kgGenerateRandomId(10);
      // Detail tambahan: satu SPBy memuat beberapa detail (satu akun). Tiap detail = satu baris kegiatan, diikat kolom sakti_paket.
      const ex = [...c.querySelectorAll('[data-ex]')].map(e => ({ mak: e.querySelector('[data-exmak]').value.trim(), jumlah: Number(e.querySelector('[data-exjm]').value) || 0 }));
      if (ex.length) {
        if (ex.some(e => !e.mak || e.jumlah <= 0)) throw new Error('Isi detail dan jumlah pada setiap detail tambahan (atau hapus barisnya).');
        if ((Number(v('jm')) || 0) - ex.reduce((t, e) => t + e.jumlah, 0) <= 0) throw new Error('Jumlah detail tambahan sudah sama dengan atau melebihi total kuitansi, sehingga detail pertama tidak bernilai. Periksa jumlahnya.');
        const semua = [mak].concat(ex.map(e => e.mak));
        if (new Set(semua).size !== semua.length) throw new Error('Ada detail yang dipilih dua kali dalam satu SPBy.');
        const akunDi = x => String(x).split('.')[5];
        if (ex.some(e => akunDi(e.mak) !== akunDi(mak) || /52411[13]/.test(e.mak))) throw new Error('Semua detail dalam satu SPBy harus satu akun yang sama.');
        const sds = new Set(semua.map(k => (c.__pokSd || {})[k]).filter(Boolean));
        if (sds.size > 1) throw new Error('Detail dalam satu SPBy berbeda sumber dana (' + [...sds].join(' dan ') + '). Pisahkan menjadi SPBy sendiri.');
      }
      const dasarBaris = (id, m, jm) => ({
        id, mak: m, uraian: urKu, pelaksana: v('pv'), tujuan: v('lk').trim(), tgl_st: normDate(tk), tgl_mulai: normDate(tk), tgl_selesai: normDate(tk),
        tgl_lpt: null, tgl_bayar: normDate(tb), jumlah: jm, user, status: kgComputeStatus(tk, '', tb, ''), tgl_sp2d: null,
        nomor_spm: '', dokumen_link: '', spby_link: '', tgl_rekam: normDate(today), perbantuan: false, kantor_id: kantor, tahun,
        ...(noSpby ? { sakti_status: 'sudah', sakti_pada: new Date().toISOString(), ...((v('jn') === 'UP' || v('jn') === 'TUP') ? { jenis_bayar: v('jn') } : {}) } : {}),
        ...(ex.length ? { sakti_paket: idKu } : {})
      });
      const idEx = ex.map(() => kgGenerateRandomId(10));
      const jmPertama = (Number(v('jm')) || 0) - ex.reduce((t, e) => t + e.jumlah, 0);   // total kuitansi dikurangi detail tambahan
      const semuaBaris = [dasarBaris(idKu, mak, jmPertama)].concat(ex.map((e, i) => dasarBaris(idEx[i], e.mak, e.jumlah)));
      let { error } = await sb.from('kegiatan').insert(semuaBaris);
      if (error && /jenis_bayar/i.test(error.message || '')) { semuaBaris.forEach(b => { delete b.jenis_bayar; }); ({ error } = await sb.from('kegiatan').insert(semuaBaris)); }   // kolom belum dibuat
      if (error) throw new Error(/sakti_paket/i.test(error.message) ? 'Kolom sakti_paket belum ada di database. Jalankan supabase-sakti-paket.sql di Supabase terlebih dulu. (' + error.message + ')' : error.message);
      // Bahan untuk pencatatan otomatis ke SAKTI (dijalankan setelah konfirmasi tersimpan tampil)
      const rincian = [{ id: idKu, mak, jumlah: jmPertama, uraian: urKu }].concat(ex.map((e, i) => ({ id: idEx[i], mak: e.mak, jumlah: e.jumlah, uraian: urKu })));
      if (!noSpby && !MOBILE) d._sakti = { id: idKu, mak, uraian: urKu, pelaksana: v('pv'), tglBayar: normDate(tb), tglMulai: normDate(tk), jumlah: rincian.reduce((t, r) => t + r.jumlah, 0), jenis: v('jn') || (window.saktiPref ? window.saktiPref.jenis() : 'UP'), petunjukItem: ((c.__pokUraian || {})[mak]) || '', rincian, potongan };
      // Foto/PDF kuitansi yang dibaca Jarwo -> Google Drive, tautan masuk kegiatan.dokumen_link
      if (d._file && window.kuitansiUnggah) {
        try {
          await window.kuitansiUnggah(d._file, { id: idKu, uraian: urKu }); d._kuitOk = true;
          if (idEx.length) { const { data: dk } = await sb.from('kegiatan').select('dokumen_link').eq('id', idKu).limit(1); const ln = dk && dk[0] && dk[0].dokumen_link; if (ln) await sb.from('kegiatan').update({ dokumen_link: ln }).in('id', idEx); }
        }
        catch (e) { d._kuitGagal = e.message || String(e); }
      }
    } else {
      const t = c.querySelector(`input[name="${id}t"]:checked`)?.value; if (!t) throw new Error('Pilih kegiatan yang dituju (klik Cari).');
      const { data: row } = await sb.from('kegiatan').select('tgl_mulai,tgl_lpt').eq('id', t).single();
      const sp = v('sp'), tb = v('tb');
      const { error } = await sb.from('kegiatan').update({
        nomor_spm: v('spm'), tgl_sp2d: normDate(sp) || null, tgl_bayar: normDate(tb) || null,
        status: kgComputeStatus(row?.tgl_mulai, row?.tgl_lpt, tb, sp)
      }).eq('id', t);
      if (error) throw new Error(error.message);
    }
    try { await sb.from('jarwo_log').insert({ kantor_id: kantor, aksi: 'simpan', keterangan: jenis }); } catch (_) {}
  }

  function init() { if (!localStorage.getItem('nip') && !localStorage.getItem('nama')) return; build(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
