/**
 * js/lapkeu-core.js
 * Inti Generator Laporan Keuangan (LK) + CaLK: pembaca berkas Excel MyIntress/Monsakti dan penyusun Word.
 * Murni logika (tanpa DOM) supaya bisa diuji di Node. Dipakai halaman js/pages/lapkeu.js.
 *
 * Berkas yang dikenali (dari nama sheet):
 *   lap_lra_face_satker_new        -> lra        Laporan Realisasi Anggaran (tahun ini dan tahun lalu)
 *   lap_neraca_satker_komparatif   -> neraca     Neraca komparatif
 *   lap_lo_satker                  -> lo         Laporan Operasional
 *   lap_lpe_satker                 -> lpe        Laporan Perubahan Ekuitas
 *   lap_lra_bel_akun_satker        -> belanja    LRA belanja per akun
 *   lap_lra_pen_akun_satker        -> pendapatan LRA pendapatan per akun
 *   lap_neraca_percobaan_akrual_*  -> nercobA    Neraca percobaan akrual
 *   lap_neraca_percobaan_kas_*     -> nercobK    Neraca percobaan kas
 */
(function (root) {
    'use strict';

    const JENIS = {
        lra: { nama: 'Laporan Realisasi Anggaran', sheet: /lap_lra_face/i },
        neraca: { nama: 'Neraca (komparatif)', sheet: /lap_neraca_satker/i },
        lo: { nama: 'Laporan Operasional', sheet: /lap_lo_satker/i },
        lpe: { nama: 'Laporan Perubahan Ekuitas', sheet: /lap_lpe_satker/i },
        belanja: { nama: 'LRA Belanja per Akun', sheet: /lap_lra_bel_akun/i },
        pendapatan: { nama: 'LRA Pendapatan per Akun', sheet: /lap_lra_pen_akun/i },
        nercobA: { nama: 'Neraca Percobaan Akrual', sheet: /lap_neraca_percobaan_akrual/i },
        nercobK: { nama: 'Neraca Percobaan Kas', sheet: /lap_neraca_percobaan_kas/i }
    };
    const URUTAN = ['lra', 'neraca', 'lo', 'lpe', 'belanja', 'pendapatan', 'nercobA', 'nercobK'];

    function klasifikasi(namaSheet) {
        for (const k of URUTAN) if (JENIS[k].sheet.test(String(namaSheet || ''))) return k;
        return null;
    }

    const teks = c => (typeof c === 'string' ? c : (c == null ? '' : String(c)));
    const angkaOk = c => typeof c === 'number' && isFinite(c);
    const norm = s => teks(s).replace(/ /g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

    // ---------------------------------------------------------------- pembaca
    function tahunDariRows(rows) {
        for (let i = 0; i < Math.min(rows.length, 14); i++) {
            const t = (rows[i] || []).map(teks).join(' ');
            if (/PER\s+\d{1,2}\s+\w+\s+\d{4}|BERAKHIR/i.test(t)) { const m = t.match(/(\d{4})\s*$/) || t.match(/(20\d{2})/); if (m) return Number(m[1]); }
        }
        return null;
    }

    function identitasDariRows(rows) {
        const o = {};
        for (let i = 0; i < rows.length; i++) {
            const r = (rows[i] || []).map(teks);
            const j = r.findIndex(c => /^SATUAN KERJA$/i.test(c.trim()));
            if (j >= 0 && !o.satker) {
                const gabung = r.slice(j + 1).concat(((rows[i + 1]) || []).map(teks)).join(' ');
                const m = gabung.match(/(KANTOR[^:()]*?)\s*(?:\(|\s)(\d{6})?\s*$/i) || gabung.match(/(KANTOR [A-Z ]+)/);
                const kd = gabung.match(/\b(\d{6})\b/);
                const nm = gabung.match(/(KANTOR [A-Z ]+?)(?=\s{2,}|\s*\d{6}|\s*Tgl|$)/);
                if (nm) o.satker = nm[1].trim();
                else if (m) o.satker = m[1].trim();
                if (kd) o.kodeSatker = kd[1];
            }
            const n = r.find(c => /NIP\s*\d{18}/.test(c)); if (n && !o.nip) o.nip = n.match(/\d{18}/)[0];
            if (r.some(c => /^KPA$/i.test(c.trim())) && !o.kpa) {
                for (let k = i + 1; k < Math.min(rows.length, i + 6); k++) {
                    const c = ((rows[k]) || []).map(teks).find(x => /^[A-Z][A-Z .',-]{4,}$/.test(x.trim()) && !/BELUM|MASIH|KPA|KETERANGAN/.test(x));
                    if (c) { o.kpa = c.trim(); break; }
                }
            }
        }
        return o;
    }

    // tabel bertingkat (LRA, LO, LPE, Neraca): baris dengan label + deret angka
    function parseTabel(rows) {
        const out = []; let aktif = false;
        for (const r0 of rows) {
            const r = (r0 || []).map(c => c == null ? '' : c);
            const lab = r.find(c => typeof c === 'string' && c.trim() !== '');
            if (lab == null) continue;
            const L = lab.replace(/ /g, ' ');
            if (/^\s*(URAIAN|NAMA PERKIRAAN)\s*$/i.test(L)) { aktif = true; continue; }
            if (/^\s*Keterangan\s*:/i.test(L)) { aktif = false; continue; }
            if (/^\s*(LAPORAN\s|lap_|Tgl Cetak|Halaman\s*$|SATUAN KERJA|KEMENTERIAN|ESELON|WILAYAH|TINGKAT SATUAN|PER \d|UNTUK PERIODE|\(DALAM RUPIAH\))/.test(L) && aktif) { aktif = false; continue; }
            if (!aktif) continue;
            if (/^\s*\d+\s*$/.test(L) || /^\s*(ANGGARAN|REALISASI|Jumlah|JUMLAH|Kenaikan.*|%|\(%\))\s*$/.test(L) && !r.some(angkaOk)) continue;
            const v = r.filter(angkaOk);
            out.push({ label: L.replace(/\s+$/, ''), n: norm(L), indent: (L.match(/^\s*/) || [''])[0].length, v });
        }
        return out;
    }

    // belanja per akun: baris kode+uraian+(anggaran semula, setelah revisi), baris berikut berisi realisasi
    function parseBelanja(rows) {
        const hasil = [], kelompok = {};
        let tunda = null;
        for (const r0 of rows) {
            const r = (r0 || []).map(c => c == null ? '' : c);
            const kode = r.find(c => typeof c === 'string' && /^\d{2,6}$/.test(c.trim()));
            const nums = r.filter(angkaOk);
            const nama = r.find(c => typeof c === 'string' && c.trim() !== '' && c !== kode && !/^\d+$/.test(c.trim()));
            if (kode && kode.trim().length === 6 && nama) { tunda = { kode: kode.trim(), nama: nama.trim(), semula: nums[0] || 0, revisi: nums[1] || 0, real: 0, kembali: 0, netto: 0 }; hasil.push(tunda); continue; }
            if (kode && kode.trim().length <= 4 && nama) { if (kode.trim().length === 2) kelompok[kode.trim()] = nama.trim(); tunda = null; continue; }
            if (tunda && !kode && nums.length >= 3 && !/JUMLAH/i.test(teks(nama))) { tunda.real = nums[0]; tunda.kembali = nums[1]; tunda.netto = nums[2]; tunda = null; }
        }
        return { akun: hasil, kelompok };
    }

    function parsePendapatan(rows) {
        const hasil = [];
        for (const r0 of rows) {
            const r = (r0 || []).map(c => c == null ? '' : c);
            const kode = r.find(c => typeof c === 'string' && /^\d{6}$/.test(c.trim()));
            if (!kode) continue;
            const nama = r.find(c => typeof c === 'string' && c.trim() !== '' && c !== kode); const nums = r.filter(angkaOk);
            if (!nama || nums.length < 4) continue;
            hasil.push({ kode: kode.trim(), nama: nama.trim(), estimasi: nums[0], real: nums[1], kembali: nums[2], netto: nums[3] });
        }
        return { akun: hasil };
    }

    function parseNercob(rows) {
        const hasil = [];
        for (const r0 of rows) {
            const r = (r0 || []).map(c => c == null ? '' : c);
            const j = r.findIndex(c => typeof c === 'string' && /^\d{6}$/.test(c.trim()));
            if (j < 0) continue;
            const k = r.findIndex((c, i) => i > j && typeof c === 'string' && c.trim() !== '');
            if (k < 0) continue;
            const nums = r.slice(k + 1).filter(angkaOk);
            if (nums.length < 2) continue;
            hasil.push({ kode: r[j].trim(), nama: r[k].replace(/ /g, ' ').trim(), debet: nums[0], kredit: nums[1] });
        }
        return { akun: hasil };
    }

    function parse(jenis, rows) {
        if (jenis === 'belanja') return parseBelanja(rows);
        if (jenis === 'pendapatan') return parsePendapatan(rows);
        if (jenis === 'nercobA' || jenis === 'nercobK') return parseNercob(rows);
        return { rows: parseTabel(rows) };
    }

    // ---------------------------------------------------------------- format angka
    const gr = n => Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const fmt = n => (n == null || !isFinite(n) || Math.round(n) === 0) ? '-' : (n < 0 ? '(' + gr(n) + ')' : gr(n));
    const rp = n => (n < 0 ? '-' : '') + 'Rp' + gr(n || 0);
    const pc = (a, b) => (b ? (a - b) / Math.abs(b) * 100 : null);
    const fp = p => (p == null || !isFinite(p)) ? '-' : (p < 0 ? '(' + Math.abs(p).toFixed(2) + ')' : p.toFixed(2));
    const naikTurun = d => (d >= 0 ? 'kenaikan' : 'penurunan');
    const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const tglPanjang = d => { const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? '' : x.getDate() + ' ' + BULAN[x.getMonth()] + ' ' + x.getFullYear(); };

    // ---------------------------------------------------------------- akses data
    function baris(set, jenis, label, opsi) {
        const d = set && set[jenis]; if (!d || !d.rows) return null;
        const n = norm(label); const semua = d.rows.filter(r => r.v.length);
        const tanpaNo = x => x.replace(/^(\d+|[a-z]|[ivx]+)\.\s*/, '');
        const cocok = semua.filter(r => r.n === n || tanpaNo(r.n) === n);
        if (cocok.length) return (opsi && opsi.terakhir) ? cocok[cocok.length - 1] : cocok[0];
        return semua.find(r => r.n.startsWith(n) || tanpaNo(r.n).startsWith(n)) || null;
    }
    const nilai = (r, i) => (r && r.v[i] != null ? r.v[i] : 0);

    function saldoAkun(a) { const d = a.kode[0]; return (d === '1' || d === '5' || d === '6') ? a.debet - a.kredit : a.kredit - a.debet; }

    // ---------------------------------------------------------------- daftar pos CaLK
    const POS_C = [
        ['C.1', 'Kas di Bendahara Pengeluaran', ['kas di bendahara pengeluaran'], ['1116']],
        ['C.2', 'Kas di Bendahara Penerimaan', ['kas di bendahara penerimaan'], ['1117']],
        ['C.3', 'Kas Lainnya dan Setara Kas', ['kas lainnya dan setara kas'], ['1118', '1119']],
        ['C.4', 'Beban Dibayar Dimuka (prepaid)', ['belanja dibayar dimuka (prepaid)', 'beban dibayar dimuka (prepaid)'], ['115']],
        ['C.5', 'Uang Muka Belanja (prepayment)', ['uang muka belanja (prepayment)'], ['116']],
        ['C.6', 'Pendapatan yang Masih Harus Diterima', ['pendapatan yang masih harus diterima'], ['114']],
        ['C.7', 'Piutang Bukan Pajak', ['piutang bukan pajak'], ['113']],
        ['C.8', 'Penyisihan Piutang Tidak Tertagih - Piutang Bukan Pajak', ['penyisihan piutang tidak tertagih - piutang bukan pajak'], []],
        ['C.9', 'Bagian Lancar Tagihan Penjualan Angsuran', ['bagian lancar tagihan penjualan angsuran'], []],
        ['C.10', 'Penyisihan Piutang Tidak Tertagih - Bagian Lancar Tagihan Penjualan Angsuran', [], []],
        ['C.11', 'Bagian Lancar Tagihan Tuntutan Perbendaharaan/Tuntutan Ganti Rugi', ['bagian lancar tagihan tuntutan perbendaharaan/tuntutan ganti rugi'], []],
        ['C.12', 'Penyisihan Piutang Tidak Tertagih - Bagian Lancar Tagihan TP/TGR', [], []],
        ['C.13', 'Persediaan', ['persediaan'], ['117']],
        ['C.14', 'Persediaan yang Belum Diregister', ['persediaan yang belum diregister'], []],
        ['C.15', 'Piutang Tagihan Tuntutan Perbendaharaan/Tuntutan Ganti Rugi', ['piutang tagihan tuntutan perbendaharaan/tuntutan ganti rugi'], []],
        ['C.16', 'Piutang Tagihan Penjualan Angsuran', ['piutang tagihan penjualan angsuran'], []],
        ['C.17', 'Piutang Jangka Panjang Lainnya', ['piutang jangka panjang lainnya'], []],
        ['C.18', 'Penyisihan Piutang Tak Tertagih - Piutang Jangka Panjang', [], []],
        ['C.19', 'Tanah', ['tanah'], ['1311']],
        ['C.20', 'Tanah Belum Diregister', ['tanah belum diregister'], []],
        ['C.21', 'Peralatan dan Mesin', ['peralatan dan mesin'], ['1321']],
        ['C.22', 'Peralatan dan Mesin Belum Diregister', ['peralatan dan mesin belum diregister'], []],
        ['C.23', 'Gedung dan Bangunan', ['gedung dan bangunan'], ['1331']],
        ['C.24', 'Gedung dan Bangunan Belum Diregister', ['gedung dan bangunan belum diregister'], []],
        ['C.25', 'Jalan, Irigasi dan Jaringan', ['jalan, irigasi dan jaringan'], ['134']],
        ['C.26', 'Jalan, Irigasi dan Jaringan Belum Diregister', [], []],
        ['C.27', 'Aset Tetap Lainnya', ['aset tetap lainnya'], ['135']],
        ['C.28', 'Aset Tetap yang Belum Diregister', [], []],
        ['C.29', 'Konstruksi Dalam Pengerjaan', ['konstruksi dalam pengerjaan'], ['136']],
        ['C.30', 'Akumulasi Penyusutan Aset Tetap', ['akumulasi penyusutan'], ['137']],
        ['C.31', 'Kemitraan Dengan Pihak Ketiga', ['kemitraan dengan pihak ketiga'], ['153']],
        ['C.32', 'Aset Tak Berwujud', ['aset tak berwujud'], ['154']],
        ['C.33', 'Aset Tak Berwujud Dalam Pengerjaan', [], []],
        ['C.34', 'Aset Lain-lain', ['aset lain-lain'], ['155']],
        ['C.35', 'Aset Lainnya yang Belum Diregister', [], []],
        ['C.36', 'Akumulasi Penyusutan dan Amortisasi Aset Lainnya', ['akumulasi penyusutan/amortisasi aset lainnya'], ['157']],
        ['C.37', 'Utang kepada Pihak Ketiga', ['utang kepada pihak ketiga'], ['212']],
        ['C.38', 'Utang yang Belum Ditagihkan', [], []],
        ['C.39', 'Hibah yang Belum Disahkan', [], []],
        ['C.40', 'Utang Kelebihan Pembayaran Pendapatan', [], []],
        ['C.41', 'Pendapatan Diterima Dimuka', [], []],
        ['C.42', 'Uang Muka dari KPPN', ['uang muka dari kppn'], ['2195']],
        ['C.43', 'Utang Jangka Pendek Lainnya', ['utang jangka pendek lainnya'], ['219']],
        ['C.44', 'Ekuitas', ['ekuitas'], []]
    ];
    const POS_D = [
        ['D.1', 'Pendapatan Negara Bukan Pajak', 'pendapatan penerimaan negara bukan pajak', ['42'], 'pendapatan'],
        ['D.2', 'Beban Pegawai', 'beban pegawai', ['51']],
        ['D.3', 'Beban Persediaan', 'beban persediaan', ['593']],
        ['D.4', 'Beban Barang dan Jasa', 'beban barang dan jasa', ['521', '522', '529']],
        ['D.5', 'Beban Pemeliharaan', 'beban pemeliharaan', ['523']],
        ['D.6', 'Beban Perjalanan Dinas', 'beban perjalanan dinas', ['524']],
        ['D.7', 'Beban Barang untuk Diserahkan kepada Masyarakat', 'beban barang untuk diserahkan kepada masyarakat', ['526']],
        ['D.8', 'Beban Bantuan Sosial', 'beban bantuan sosial', ['57']],
        ['D.9', 'Beban Penyusutan dan Amortisasi', 'beban penyusutan dan amortisasi', ['591', '592']],
        ['D.10', 'Beban Penyisihan Piutang Tak Tertagih', 'beban penyisihan piutang tak tertagih', ['595']],
        ['D.11', 'Surplus (Defisit) Penjualan Aset Non Lancar', 'surplus/defisit pelepasan aset', ['596', '425122']],
        ['D.12', 'Surplus (Defisit) Penyelesaian Kewajiban Jangka Panjang', 'surplus/defisit penyelesaian kewajiban jangka panjang', []],
        ['D.13', 'Surplus (Defisit) dari Kegiatan Non Operasional Lainnya', 'surplus/defisit dari kegiatan non operasional lainnya', []],
        ['D.14', 'Pos Luar Biasa', 'pos luar biasa', []]
    ];

    // ---------------------------------------------------------------- ringkasan angka
    function ringkas(set) {
        const S = {};
        const pend = baris(set, 'lra', 'jumlah pendapatan negara dan hibah'), bel = baris(set, 'lra', 'jumlah belanja negara (b.i + b.ii)');
        S.pendAng = nilai(pend, 0); S.pendReal = nilai(pend, 1); S.pendAngL = nilai(pend, 4); S.pendRealL = nilai(pend, 5);
        S.belAng = nilai(bel, 0); S.belReal = nilai(bel, 1); S.belAngL = nilai(bel, 4); S.belRealL = nilai(bel, 5);
        const nv = l => baris(set, 'neraca', l);
        S.asetLancar = [nilai(nv('jumlah aset lancar'), 0), nilai(nv('jumlah aset lancar'), 1)];
        S.asetTetap = [nilai(nv('jumlah aset tetap'), 0), nilai(nv('jumlah aset tetap'), 1)];
        S.asetLain = [nilai(nv('jumlah aset lainnya'), 0), nilai(nv('jumlah aset lainnya'), 1)];
        S.aset = [nilai(nv('jumlah aset'), 0), nilai(nv('jumlah aset'), 1)];
        S.kewajiban = [nilai(nv('jumlah kewajiban'), 0), nilai(nv('jumlah kewajiban'), 1)];
        S.ekuitas = [nilai(nv('jumlah ekuitas'), 0), nilai(nv('jumlah ekuitas'), 1)];
        const lo = l => baris(set, 'lo', l);
        S.loPend = [nilai(lo('jumlah pendapatan'), 0), nilai(lo('jumlah pendapatan'), 1)];
        S.loBeban = [nilai(lo('jumlah beban'), 0), nilai(lo('jumlah beban'), 1)];
        S.loOper = [nilai(lo('surplus/defisit dari kegiatan operasional'), 0), nilai(lo('surplus/defisit dari kegiatan operasional'), 1)];
        S.loNonOper = [nilai(lo('jumlah surplus/defisit dari kegiatan non operasional'), 0), nilai(lo('jumlah surplus/defisit dari kegiatan non operasional'), 1)];
        S.loPosLB = [nilai(lo('pos luar biasa'), 0), nilai(lo('pos luar biasa'), 1)];
        S.surplus = [nilai(lo('surplus/defisit - lo'), 0), nilai(lo('surplus/defisit - lo'), 1)];
        const lp = l => baris(set, 'lpe', l);
        S.ekAwal = [nilai(lp('ekuitas awal'), 0), nilai(lp('ekuitas awal'), 1)];
        S.koreksi = [nilai(lp('koreksi yang menambah/mengurang'), 0), nilai(lp('koreksi yang menambah/mengurang'), 1)];
        S.antarEntitas = [nilai(lp('transaksi antar entitas'), 0), nilai(lp('transaksi antar entitas'), 1)];
        S.ekAkhir = [nilai(lp('ekuitas akhir'), 0), nilai(lp('ekuitas akhir'), 1)];
        S.seimbang = Math.round(S.aset[0]) === Math.round(S.kewajiban[0] + S.ekuitas[0]);
        S.lpeCocok = Math.round(S.ekAkhir[0]) === Math.round(S.ekuitas[0]);
        return S;
    }

    // pemeriksaan silang sederhana sebelum menyusun dokumen
    function periksa(set) {
        const S = ringkas(set), m = [];
        if (set.neraca && !S.seimbang) m.push('Neraca tidak seimbang: Aset ' + rp(S.aset[0]) + ' berbeda dari Kewajiban + Ekuitas ' + rp(S.kewajiban[0] + S.ekuitas[0]) + '.');
        if (set.lpe && set.neraca && !S.lpeCocok) m.push('Ekuitas akhir pada LPE (' + rp(S.ekAkhir[0]) + ') berbeda dari Ekuitas di Neraca (' + rp(S.ekuitas[0]) + ').');
        if (set.lo && set.lpe && Math.round(S.surplus[0]) !== Math.round(nilai(baris(set, 'lpe', 'surplus/defisit-lo'), 0))) m.push('Surplus/Defisit LO pada LO berbeda dari yang tercantum di LPE.');
        if (set.lra && set.pendapatan) {
            const tot = set.pendapatan.akun.reduce((a, x) => a + x.netto, 0);
            if (Math.round(tot) !== Math.round(S.pendReal)) m.push('Jumlah pendapatan per akun (' + rp(tot) + ') berbeda dari LRA (' + rp(S.pendReal) + ').');
        }
        if (set.lra && set.belanja) {
            const tot = set.belanja.akun.reduce((a, x) => a + x.netto, 0);
            if (Math.round(tot) !== Math.round(S.belReal)) m.push('Jumlah belanja per akun (' + rp(tot) + ') berbeda dari LRA (' + rp(S.belReal) + ').');
        }
        return m;
    }

    // ---------------------------------------------------------------- penyusun Word
    function buatDokumen(docx, set, prev, o) {
        const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, HeadingLevel, ShadingType, BorderStyle, Footer, PageNumber, TableOfContents, PageBreak, Bookmark, InternalHyperlink, PageReference, TabStopType, LeaderType } = docx;
        const T = Number(o.tahun), P = T - 1, S = ringkas(set);
        prev = prev || {};
        const manual = o.manual || {};
        const tglAkhir = '31 Desember ' + T, kantor = o.kantor || '[Nama Kantor]';
        const FONT = 'Arial';
        const LEBAR = 9638;

        // --- unsur dasar
        const runs = (t, f) => teks(t).split(/(\[[^\]]+\])/).filter(x => x !== '').map(s => new TextRun(Object.assign({ text: s, font: FONT, size: 20 }, f || {}, /^\[[^\]]+\]$/.test(s) ? { highlight: 'yellow' } : {})));
        const para = (t, f) => new Paragraph({ children: runs(t, f && f.run), alignment: (f && f.align) || AlignmentType.JUSTIFIED, spacing: { after: (f && f.after != null) ? f.after : 120, line: 276 }, indent: f && f.indent, keepNext: f && f.keepNext, pageBreakBefore: f && f.pageBreakBefore });
        const tengah = (t, f) => para(t, Object.assign({ align: AlignmentType.CENTER }, f || {}));
        const HEADS = []; let nomorH = 0;
        const judul = (t, lv, f) => {
            const id = 'h' + (++nomorH); if (!(f && f.tanpaDaftar)) HEADS.push({ id, t, lv });
            return new Paragraph({ heading: lv === 1 ? HeadingLevel.HEADING_1 : lv === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, children: [new Bookmark({ id, children: [new TextRun({ text: t, font: FONT, bold: true, size: lv === 1 ? 26 : lv === 2 ? 22 : 20, color: lv === 1 ? '1F4E79' : '000000' })] })], spacing: { before: lv === 1 ? 240 : 200, after: 120 }, keepNext: true, pageBreakBefore: f && f.pageBreakBefore, alignment: AlignmentType.LEFT });
        };
        // judul pos dengan keterangan di margin kiri (nama pos dan nilainya), seperti CaLK contoh
        const judulPos = (t, nama, nilaiPos) => {
            const tanpa = { top: { style: BorderStyle.NIL, size: 0, color: 'auto' }, bottom: { style: BorderStyle.NIL, size: 0, color: 'auto' }, left: { style: BorderStyle.NIL, size: 0, color: 'auto' }, right: { style: BorderStyle.NIL, size: 0, color: 'auto' } };
            const kiri = new TableCell({ width: { size: 1700, type: WidthType.DXA }, borders: tanpa, margins: { top: 0, bottom: 0, left: 0, right: 80 }, children: [new Paragraph({ children: [new TextRun({ text: nama, font: FONT, size: 15, italics: true, color: '2E75B6' })], spacing: { before: 200, after: 0 } }), new Paragraph({ children: [new TextRun({ text: 'Rp' + gr(nilaiPos || 0), font: FONT, size: 15, italics: true, color: '2E75B6' })], spacing: { after: 0 } })] });
            const kanan = new TableCell({ width: { size: LEBAR - 1700, type: WidthType.DXA }, borders: tanpa, margins: { top: 0, bottom: 60, left: 120, right: 0 }, children: [judul(t, 3)] });
            return new Table({ layout: docx.TableLayoutType ? docx.TableLayoutType.FIXED : undefined, width: { size: LEBAR, type: WidthType.DXA }, columnWidths: [1700, LEBAR - 1700], borders: { top: { style: BorderStyle.NIL, size: 0, color: 'auto' }, bottom: { style: BorderStyle.NIL, size: 0, color: 'auto' }, left: { style: BorderStyle.NIL, size: 0, color: 'auto' }, right: { style: BorderStyle.NIL, size: 0, color: 'auto' }, insideHorizontal: { style: BorderStyle.NIL, size: 0, color: 'auto' }, insideVertical: { style: BorderStyle.NIL, size: 0, color: 'auto' } }, rows: [new TableRow({ cantSplit: true, children: [kiri, kanan] })] });
        };
        // daftar isi statis (judul + nomor halaman lewat PAGEREF); tetap terbaca di LibreOffice dan Word
        const daftarIsi = () => HEADS.map(h => new Paragraph({
            tabStops: [{ type: TabStopType.RIGHT, position: LEBAR, leader: LeaderType.DOT }],
            indent: { left: (h.lv - 1) * 360 }, spacing: { after: h.lv === 1 ? 80 : 20 },
            children: [new InternalHyperlink({ anchor: h.id, children: [new TextRun({ text: h.t, font: FONT, size: h.lv === 3 ? 17 : 19, bold: h.lv === 1 })] }), new TextRun({ text: '\t', font: FONT, size: 18 }), new PageReference(h.id)]
        }));
        const garis = '999999';
        const sisi = { style: BorderStyle.SINGLE, size: 4, color: garis };
        const batas = { top: sisi, bottom: sisi, left: sisi, right: sisi };
        function tabel(kepala, isi, lebar, opsi) {
            opsi = opsi || {};
            const tot = lebar.reduce((a, b) => a + b, 0), sk = LEBAR / tot;
            const w = lebar.map(x => Math.round(x * sk));
            const sel = (t, i, h, tebal, miring) => new TableCell({
                width: { size: w[i], type: WidthType.DXA }, borders: batas, margins: { top: 40, bottom: 40, left: 80, right: 80 },
                shading: h ? { type: ShadingType.CLEAR, fill: 'D9E2F3', color: 'auto' } : (tebal ? { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } : undefined),
                children: [new Paragraph({ alignment: (h || i === 0) ? (h ? AlignmentType.CENTER : AlignmentType.LEFT) : (opsi.rata && opsi.rata[i]) || AlignmentType.RIGHT, children: [new TextRun({ text: teks(t), font: FONT, size: 17, bold: h || tebal, italics: miring })] })]
            });
            const baris_ = [new TableRow({ tableHeader: true, children: kepala.map((t, i) => sel(t, i, true)) })];
            isi.forEach(r => { const tebal = r.tebal, kolom = r.k || r; baris_.push(new TableRow({ cantSplit: true, children: kolom.map((t, i) => sel(t, i, false, tebal, r.miring)) })); });
            return new Table({ width: { size: LEBAR, type: WidthType.DXA }, columnWidths: w, rows: baris_ });
        }
        const spasi = () => new Paragraph({ children: [], spacing: { after: 120 } });
        const caption = t => para(t, { align: AlignmentType.CENTER, run: { bold: true, size: 18 }, after: 80, keepNext: true });

        // tabel perbandingan 2 tahun (uraian | T | P | %)
        const banding = (judulTabel, daftar, jum) => {
            const isi = daftar.map(d => ({ k: [d[0], fmt(d[1]), fmt(d[2]), fp(pc(d[1], d[2]))] }));
            if (jum) { const a = daftar.reduce((s, d) => s + d[1], 0), b = daftar.reduce((s, d) => s + d[2], 0); isi.push({ tebal: true, k: ['Jumlah', fmt(a), fmt(b), fp(pc(a, b))] }); }
            return [caption(judulTabel), tabel(['URAIAN', 'TA ' + T, 'TA ' + P, '%'], isi, [44, 20, 20, 10]), spasi()];
        };
        const penjelasan = (id, adaNilai) => {
            const t = (manual[id] || '').trim();
            if (t) return t.split(/\n+/).map(x => para(x));
            return adaNilai ? [para('[Penjelasan ' + id + ' belum diisi: sebutkan penyebab kenaikan/penurunan dan hal penting lainnya]')] : [];
        };

        const K = [];   // isi bagian utama

        // ============ SAMPUL
        const sampul = [
            tengah('Laporan Keuangan Tahunan (' + (o.status || 'Unaudited') + ') ' + T, { run: { size: 28, color: '1F3864' }, after: 3200 }),
            tengah(kantor, { run: { bold: true, size: 40, color: '1F3864' }, after: 120 }),
            tengah('Untuk Periode yang Berakhir Tanggal ' + tglAkhir, { run: { size: 24, color: '1F3864' }, after: 3000 }),
            tengah(o.alamat1 || '', { run: { bold: true } }), tengah(o.alamat2 || '', { run: { bold: true } }), tengah(o.alamat3 || '', { run: { bold: true } })
        ];

        // ============ KATA PENGANTAR
        const ttd = (tglTxt) => [
            para((o.kota || '[Kota]') + ', ' + tglTxt, { align: AlignmentType.LEFT, indent: { left: 5000 }, after: 0 }),
            para('Kepala Kantor', { align: AlignmentType.LEFT, indent: { left: 5000 }, after: 1200 }),
            para(o.kepala || '[Nama Kepala Kantor]', { align: AlignmentType.LEFT, indent: { left: 5000 }, after: 0, run: { bold: true } }),
            para(o.nip ? 'NIP ' + o.nip : '', { align: AlignmentType.LEFT, indent: { left: 5000 }, after: 0 })
        ];
        const tglTtd = o.tglTtd ? tglPanjang(o.tglTtd) : tglAkhir;
        const depan = [
            judul('KATA PENGANTAR', 1, { pageBreakBefore: true }),
            para('Sebagaimana diamanatkan Undang-Undang Nomor 17 Tahun 2003 tentang Keuangan Negara bahwa Menteri/Pimpinan Lembaga sebagai Pengguna Anggaran/Barang mempunyai tugas antara lain menyusun dan menyampaikan laporan keuangan Kementerian/Lembaga yang dipimpinnya.'),
            para(kantor + ' adalah salah satu entitas akuntansi di bawah Kementerian Keuangan yang berkewajiban menyelenggarakan akuntansi dan laporan pertanggungjawaban atas pelaksanaan Anggaran Pendapatan dan Belanja Negara. Salah satu pelaksanaannya adalah dengan menyusun laporan keuangan berupa Laporan Realisasi Anggaran, Neraca, Laporan Operasional, Laporan Perubahan Ekuitas, dan Catatan atas Laporan Keuangan.'),
            para('Penyusunan Laporan Keuangan mengacu pada Peraturan Pemerintah Nomor 71 Tahun 2010 tentang Standar Akuntansi Pemerintahan dan kaidah-kaidah pengelolaan keuangan yang sehat dalam pemerintahan. Laporan Keuangan ini telah disusun dan disajikan dengan basis akrual sehingga akan mampu menyajikan informasi keuangan yang transparan, akurat, dan akuntabel.'),
            para('Laporan keuangan ini diharapkan dapat memberikan informasi yang berguna kepada para pengguna laporan, khususnya sebagai sarana untuk meningkatkan akuntabilitas/pertanggungjawaban dan transparansi pengelolaan keuangan negara pada ' + kantor + '. Di samping itu, laporan keuangan ini juga dimaksudkan untuk memberikan informasi kepada manajemen dalam pengambilan keputusan dalam usaha untuk mewujudkan tata kelola pemerintahan yang baik (good governance).'),
            spasi(), ...ttd(tglTtd),
            judul('DAFTAR ISI', 1, { pageBreakBefore: true, tanpaDaftar: true }),
            'DAFTAR_ISI',
            judul('PERNYATAAN TANGGUNG JAWAB', 1, { pageBreakBefore: true }),
            para('Laporan Keuangan ' + (o.status || 'Unaudited') + ' Tahun Anggaran ' + T + ' ' + kantor + ' yang terdiri dari: Laporan Realisasi Anggaran, Neraca, Laporan Operasional, Laporan Perubahan Ekuitas dan Catatan atas Laporan Keuangan periode ' + tglAkhir + ' sebagaimana terlampir, adalah merupakan tanggung jawab kami.'),
            para('Laporan Keuangan ' + (o.status || 'Unaudited') + ' Tahun Anggaran ' + T + ' tersebut telah disusun berdasarkan sistem pengendalian intern yang memadai dan isinya telah menyajikan informasi pelaksanaan anggaran dan posisi keuangan secara layak sesuai dengan Standar Akuntansi Pemerintahan.'),
            spasi(), ...ttd(tglTtd)
        ];

        // ============ RINGKASAN
        const persenReal = (a, b) => b ? (a / b * 100).toFixed(2) : '0.00';
        const ringkasan = [
            judul('RINGKASAN LAPORAN', 1, { pageBreakBefore: true }),
            para('Laporan Keuangan ' + kantor + ' Tahun ' + T + ' ini telah disusun dan disajikan sesuai dengan Peraturan Pemerintah Nomor 71 Tahun 2010 tentang Standar Akuntansi Pemerintahan (SAP) dan berdasarkan kaidah-kaidah pengelolaan keuangan yang sehat di lingkungan pemerintahan. Laporan Keuangan ini meliputi:'),
            para('1. LAPORAN REALISASI ANGGARAN', { run: { bold: true }, after: 40 }),
            para('Laporan Realisasi Anggaran menggambarkan perbandingan antara anggaran dengan realisasinya, yang mencakup unsur-unsur pendapatan LRA dan belanja selama periode 1 Januari sampai dengan ' + tglAkhir + '.'),
            para('Realisasi Pendapatan Negara sampai dengan ' + tglAkhir + ' adalah sebesar ' + rp(S.pendReal) + ' atau mencapai ' + persenReal(S.pendReal, S.pendAng) + ' persen dari estimasi pendapatan LRA sebesar ' + rp(S.pendAng) + '.'),
            para('Realisasi Belanja Negara sampai dengan ' + tglAkhir + ' adalah sebesar ' + rp(S.belReal) + ' atau mencapai ' + persenReal(S.belReal, S.belAng) + ' persen dari alokasi anggaran sebesar ' + rp(S.belAng) + '.'),
            para('2. NERACA', { run: { bold: true }, after: 40 }),
            para('Neraca menggambarkan posisi keuangan entitas mengenai aset, kewajiban, dan ekuitas pada ' + tglAkhir + '. Nilai aset per ' + tglAkhir + ' dicatat dan disajikan sebesar ' + rp(S.aset[0]) + ' yang terdiri dari aset lancar sebesar ' + rp(S.asetLancar[0]) + ', aset tetap (neto) sebesar ' + rp(S.asetTetap[0]) + ', dan aset lainnya (neto) sebesar ' + rp(S.asetLain[0]) + '.'),
            para('Nilai kewajiban dan ekuitas masing-masing sebesar ' + rp(S.kewajiban[0]) + ' dan ' + rp(S.ekuitas[0]) + '.'),
            para('3. LAPORAN OPERASIONAL', { run: { bold: true }, after: 40 }),
            para('Laporan Operasional menyajikan berbagai unsur pendapatan-LO, beban, surplus/defisit dari operasi, surplus/defisit dari kegiatan non operasional, surplus/defisit sebelum pos luar biasa, pos luar biasa, dan surplus/defisit-LO yang diperlukan untuk penyajian yang wajar.'),
            para('Pendapatan LO untuk periode sampai dengan ' + tglAkhir + ' adalah sebesar ' + rp(S.loPend[0]) + ' sedangkan jumlah beban dari kegiatan operasional adalah sebesar ' + rp(S.loBeban[0]) + ' sehingga terdapat ' + (S.loOper[0] >= 0 ? 'surplus' : 'defisit') + ' dari kegiatan operasional sebesar ' + rp(S.loOper[0]) + '. Surplus kegiatan non operasional dan defisit pos luar biasa masing-masing sebesar ' + rp(S.loNonOper[0]) + ' dan ' + rp(S.loPosLB[0]) + ' sehingga entitas mengalami ' + (S.surplus[0] >= 0 ? 'surplus' : 'defisit') + '-LO sebesar ' + rp(S.surplus[0]) + '.'),
            para('4. LAPORAN PERUBAHAN EKUITAS', { run: { bold: true }, after: 40 }),
            para('Laporan Perubahan Ekuitas menyajikan informasi kenaikan atau penurunan ekuitas tahun pelaporan dibandingkan dengan tahun sebelumnya. Ekuitas pada tanggal 1 Januari ' + T + ' sebesar ' + rp(S.ekAwal[0]) + ', ditambah surplus-LO sebesar ' + rp(S.surplus[0]) + ', kemudian dikurangi koreksi-koreksi sebesar ' + rp(S.koreksi[0]) + ' dan transaksi antar entitas sebesar ' + rp(S.antarEntitas[0]) + ' sehingga ekuitas entitas pada tanggal ' + tglAkhir + ' adalah senilai ' + rp(S.ekAkhir[0]) + '.'),
            para('5. CATATAN ATAS LAPORAN KEUANGAN', { run: { bold: true }, after: 40 }),
            para('Catatan atas Laporan Keuangan menyajikan informasi tentang penjelasan atau daftar terinci atau analisis atas nilai suatu pos yang disajikan dalam Laporan Realisasi Anggaran, Neraca, Laporan Operasional, dan Laporan Perubahan Ekuitas. Termasuk pula dalam CaLK adalah penyajian informasi yang diharuskan dan dianjurkan oleh Standar Akuntansi Pemerintahan serta pengungkapan-pengungkapan lainnya yang diperlukan untuk penyajian yang wajar atas laporan keuangan.'),
            para('Dalam penyajian Laporan Realisasi Anggaran untuk periode yang berakhir pada tanggal ' + tglAkhir + ', disusun dan disajikan berdasarkan basis kas. Sedangkan Neraca, Laporan Operasional dan Laporan Perubahan Ekuitas untuk Tahun ' + T + ' disusun dan disajikan berdasarkan basis akrual.')
        ];

        // ============ LAPORAN UTAMA (I - IV)
        const kolomLap = (d) => d.rows.filter(r => r.v.length || true);
        const tabelLapBandingan = (nm, d, jenis) => {
            const isi = d.rows.map(r => {
                const head = !r.v.length;
                const pad = ' '.repeat(Math.max(0, Math.round(r.indent / 2)));
                const tebal = head || /^(jumlah|surplus|ekuitas akhir|kenaikan)/i.test(r.n);
                return { tebal, k: [pad + r.label.trim(), head ? '' : fmt(r.v[0]), head ? '' : fmt(r.v[1]), head ? '' : fp(pc(r.v[0], r.v[1]))] };
            });
            return tabel(['URAIAN', String(T), String(P), '%'], isi, [52, 18, 18, 12]);
        };
        const lapLRA = () => {
            const d = set.lra; if (!d) return [para('[Berkas LRA belum diunggah]')];
            const isi = d.rows.map(r => {
                const head = !r.v.length, pad = ' '.repeat(Math.max(0, Math.round(r.indent / 2)));
                const tebal = head || /^(jumlah|[a-c]\.)/i.test(r.n);
                return { tebal, k: [pad + r.label.trim(), head ? '' : fmt(r.v[0]), head ? '' : fmt(r.v[1]), head ? '' : fp(r.v[0] ? r.v[1] / r.v[0] * 100 : null), head ? '' : fmt(r.v[5])] };
            });
            return [tabel(['URAIAN', 'ANGGARAN ' + T, 'REALISASI ' + T, '% thd Angg', 'REALISASI ' + P], isi, [40, 17, 17, 9, 17])];
        };
        const lap = [
            judul('I. LAPORAN REALISASI ANGGARAN', 1, { pageBreakBefore: true }), tengah('Untuk Periode yang Berakhir sampai dengan ' + tglAkhir + ' dan ' + P + ' (dalam rupiah)', { run: { italics: true } }), ...lapLRA(),
            judul('II. NERACA', 1, { pageBreakBefore: true }), tengah('Per ' + tglAkhir + ' dan ' + P + ' (dalam rupiah)', { run: { italics: true } }), set.neraca ? tabelLapBandingan('Neraca', set.neraca) : para('[Berkas Neraca belum diunggah]'),
            judul('III. LAPORAN OPERASIONAL', 1, { pageBreakBefore: true }), tengah('Untuk Periode yang Berakhir sampai dengan ' + tglAkhir + ' dan ' + P + ' (dalam rupiah)', { run: { italics: true } }), set.lo ? tabelLapBandingan('LO', set.lo) : para('[Berkas LO belum diunggah]'),
            judul('IV. LAPORAN PERUBAHAN EKUITAS', 1, { pageBreakBefore: true }), tengah('Untuk Tahun yang Berakhir sampai dengan ' + tglAkhir + ' dan ' + P + ' (dalam rupiah)', { run: { italics: true } }), set.lpe ? tabelLapBandingan('LPE', set.lpe) : para('[Berkas LPE belum diunggah]')
        ];

        // ============ CaLK
        const A = [
            judul('V. CATATAN ATAS LAPORAN KEUANGAN', 1, { pageBreakBefore: true }),
            judul('A. Penjelasan Umum', 2),
            judul('A.1 Profil dan Kebijakan Teknis', 3),
            ...(o.profil && o.profil.trim() ? o.profil.trim().split(/\n+/).map(x => para(x)) : [para('[Isi profil kantor: dasar hukum, tugas dan fungsi, visi misi, struktur organisasi, jumlah pegawai, dan capaian kinerja]')]),
            judul('A.2 Pendekatan Penyusunan Laporan Keuangan', 3),
            para('Laporan Keuangan periode ' + tglAkhir + ' ini merupakan laporan yang mencakup seluruh aspek keuangan yang dikelola oleh ' + kantor + '. Laporan Keuangan ini dihasilkan melalui Sistem Akuntansi Instansi (SAI), yaitu serangkaian prosedur manual maupun yang terkomputerisasi mulai dari pengumpulan data, pencatatan, dan pengikhtisaran sampai dengan pelaporan posisi keuangan dan operasi keuangan pada Kementerian Negara/Lembaga.'),
            para('SAI terdiri dari Sistem Akuntansi Instansi Berbasis Akrual Tingkat Instansi (SAKTI) dan Monitoring SAKTI (MONSAKTI). SAI dirancang untuk menghasilkan Laporan Keuangan Satuan Kerja yang terdiri dari Laporan Realisasi Anggaran, Neraca, Laporan Operasional, dan Laporan Perubahan Ekuitas.'),
            judul('A.3 Basis Akuntansi', 3),
            para('Menerapkan basis akrual dalam penyusunan dan penyajian Neraca, Laporan Operasional, dan Laporan Perubahan Ekuitas serta basis kas untuk penyusunan dan penyajian Laporan Realisasi Anggaran. Basis akrual adalah basis akuntansi yang mengakui pengaruh transaksi dan peristiwa lainnya pada saat transaksi dan peristiwa itu terjadi, tanpa memperhatikan saat kas atau setara kas diterima atau dibayarkan. Basis kas mengakui pengaruh transaksi atau peristiwa lainnya pada saat kas atau setara kas diterima atau dibayarkan. Hal ini sesuai dengan Standar Akuntansi Pemerintahan yang ditetapkan dengan Peraturan Pemerintah Nomor 71 Tahun 2010.'),
            judul('A.4 Dasar Pengukuran', 3),
            para('Pengukuran adalah proses penetapan nilai uang untuk mengakui dan memasukkan setiap pos dalam laporan keuangan. Dasar pengukuran yang diterapkan dalam penyusunan dan penyajian Laporan Keuangan adalah dengan menggunakan nilai historis. Aset dicatat sebesar pengeluaran/penggunaan sumber daya ekonomi atau sebesar nilai wajar dari imbalan yang diberikan untuk memperoleh aset tersebut. Kewajiban dicatat sebesar nilai wajar sumber daya ekonomi yang digunakan pemerintah untuk memenuhi kewajiban yang bersangkutan. Pengukuran pos-pos laporan keuangan menggunakan mata uang rupiah.'),
            judul('A.5 Kebijakan Akuntansi', 3),
            para('Penyusunan dan penyajian Laporan Keuangan Tahun ' + T + ' telah mengacu pada Standar Akuntansi Pemerintahan (SAP). Kebijakan akuntansi yang diterapkan dalam laporan keuangan ini adalah kebijakan yang ditetapkan oleh Kementerian Keuangan yang merupakan entitas pelaporan dari ' + kantor + '. Di samping itu, dalam penyusunannya telah diterapkan kaidah-kaidah pengelolaan keuangan yang sehat di lingkungan pemerintahan.'),
            ...(o.kebijakan && o.kebijakan.trim() ? o.kebijakan.trim().split(/\n+/).map(x => para(x)) : [para('[Tambahkan uraian kebijakan akuntansi per pos (pendapatan, belanja, persediaan, aset tetap, penyusutan, dan lain-lain) bila diperlukan]')])
        ];

        // --- B
        const B = [judul('B. Penjelasan atas Pos-pos Laporan Realisasi Anggaran', 2)];
        const kpl = (kd) => kd;
        B.push(judul('B.1 Pendapatan', 3),
            para('Realisasi Pendapatan untuk periode yang berakhir pada ' + tglAkhir + ' adalah sebesar ' + rp(S.pendReal) + ' atau mencapai ' + persenReal(S.pendReal, S.pendAng) + ' persen dari estimasi pendapatan yang ditetapkan sebesar ' + rp(S.pendAng) + '. Dibandingkan dengan tahun ' + P + ' (' + rp(S.pendRealL) + '), realisasi pendapatan mengalami ' + naikTurun(S.pendReal - S.pendRealL) + ' sebesar ' + fp(pc(S.pendReal, S.pendRealL)).replace(/[()]/g, '') + ' persen.'),
            tabel(['URAIAN', 'ANGGARAN ' + T, 'REALISASI ' + T, '%', 'REALISASI ' + P], [{ tebal: true, k: ['Pendapatan Negara Bukan Pajak', fmt(S.pendAng), fmt(S.pendReal), persenReal(S.pendReal, S.pendAng), fmt(S.pendRealL)] }], [38, 18, 18, 8, 18]), spacing());
        function spacing() { return spasi(); }
        const pendP = {}; ((prev.pendapatan && prev.pendapatan.akun) || []).forEach(a => { pendP[a.kode] = a.netto; });
        if (set.pendapatan) {
            const adaPrev = !!prev.pendapatan;
            B.push(...(adaPrev ? banding('Rincian Pendapatan Negara Bukan Pajak TA ' + T + ' dan ' + P, set.pendapatan.akun.map(a => [a.nama, a.netto, pendP[a.kode] || 0]), true)
                : [caption('Rincian Pendapatan Negara Bukan Pajak TA ' + T), tabel(['URAIAN', 'ESTIMASI', 'REALISASI', '%'], set.pendapatan.akun.map(a => [a.nama, fmt(a.estimasi), fmt(a.netto), a.estimasi ? (a.netto / a.estimasi * 100).toFixed(2) : '-']).concat([{ tebal: true, k: ['Jumlah', fmt(set.pendapatan.akun.reduce((s, a) => s + a.estimasi, 0)), fmt(set.pendapatan.akun.reduce((s, a) => s + a.netto, 0)), ''] }]), [46, 20, 20, 10]), spasi()]));
        } else B.push(para('[Berkas LRA Pendapatan per Akun belum diunggah]'));
        B.push(...penjelasan('B.1', true));

        B.push(judul('B.2 Belanja', 3),
            para('Realisasi Belanja pada TA ' + T + ' adalah sebesar ' + rp(S.belReal) + ' atau ' + persenReal(S.belReal, S.belAng) + ' persen dari anggaran belanja sebesar ' + rp(S.belAng) + '. Dibandingkan dengan tahun ' + P + ' (' + rp(S.belRealL) + '), realisasi belanja mengalami ' + naikTurun(S.belReal - S.belRealL) + ' sebesar ' + fp(pc(S.belReal, S.belRealL)).replace(/[()]/g, '') + ' persen.'));
        const jenisBel = [['B.3', 'Belanja Pegawai', 'belanja pegawai'], ['B.4', 'Belanja Barang', 'belanja barang'], ['B.5', 'Belanja Modal', 'belanja modal'], ['B.6', 'Belanja Bantuan Sosial', 'belanja bantuan sosial']];
        const bar = jenisBel.map(j => { const r = baris(set, 'lra', j[2]); return { id: j[0], nama: j[1], r }; });
        B.push(tabel(['URAIAN', 'ANGGARAN ' + T, 'REALISASI ' + T, '%', 'REALISASI ' + P], bar.map(b => [b.nama, fmt(nilai(b.r, 0)), fmt(nilai(b.r, 1)), persenReal(nilai(b.r, 1), nilai(b.r, 0)), fmt(nilai(b.r, 5))]).concat([{ tebal: true, k: ['Jumlah Belanja', fmt(S.belAng), fmt(S.belReal), persenReal(S.belReal, S.belAng), fmt(S.belRealL)] }]), [34, 17, 17, 9, 17]), spasi());
        const awalBel = { 'B.3': '51', 'B.4': '52', 'B.5': '53', 'B.6': '57' };
        const belP = {}; ((prev.belanja && prev.belanja.akun) || []).forEach(a => { belP[a.kode] = a.netto; });
        bar.forEach(b => {
            const cur = nilai(b.r, 1), lalu = nilai(b.r, 5), ang = nilai(b.r, 0);
            B.push(judulPos(b.id + ' ' + b.nama, b.nama, cur));
            if (!cur && !lalu) { B.push(para('Realisasi ' + b.nama + ' per tanggal ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar Rp0 dan Rp0. Tidak terdapat realisasi ' + b.nama.toLowerCase() + ' pada tahun ' + T + '.')); return; }
            B.push(para('Realisasi ' + b.nama + ' per tanggal ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar ' + rp(cur) + ' dan ' + rp(lalu) + ' atau ' + persenReal(cur, ang) + ' persen dari anggaran ' + T + ' sebesar ' + rp(ang) + '. Realisasi tersebut mengalami ' + naikTurun(cur - lalu) + ' sebesar ' + fp(pc(cur, lalu)).replace(/[()]/g, '') + ' persen dibandingkan realisasi tahun ' + P + '.'));
            const akun = set.belanja ? set.belanja.akun.filter(a => a.kode.startsWith(awalBel[b.id])) : [];
            if (akun.length) {
                const adaPrev = !!prev.belanja;
                if (adaPrev) B.push(...banding('Rincian ' + b.nama + ' TA ' + T + ' dan ' + P, akun.map(a => [a.nama, a.netto, belP[a.kode] || 0]), true));
                else B.push(caption('Rincian ' + b.nama + ' TA ' + T), tabel(['AKUN', 'ANGGARAN', 'REALISASI', '%'], akun.map(a => [a.kode + ' ' + a.nama, fmt(a.revisi), fmt(a.netto), a.revisi ? (a.netto / a.revisi * 100).toFixed(2) : '-']).concat([{ tebal: true, k: ['Jumlah', fmt(akun.reduce((s, a) => s + a.revisi, 0)), fmt(akun.reduce((s, a) => s + a.netto, 0)), ''] }]), [50, 18, 18, 10]), spasi());
            }
            B.push(...penjelasan(b.id, true));
        });
        B.push(judul('B.7 Catatan Penting Lainnya Laporan Realisasi Anggaran', 3), ...(((manual['B.7'] || '').trim()) ? manual['B.7'].split(/\n+/).map(x => para(x)) : [para('-')]));

        // --- C
        const C = [judul('C. Penjelasan atas Pos-pos Neraca', 2)];
        const akrual = (set.nercobA && set.nercobA.akun) || [], akrualP = (prev.nercobA && prev.nercobA.akun) || [];
        const urutPrefix = [];
        POS_C.forEach(p => p[3].forEach(x => urutPrefix.push([x, p[0]])));
        urutPrefix.sort((a, b) => b[0].length - a[0].length);
        const posAkun = kode => { const h = urutPrefix.find(x => kode.startsWith(x[0])); return h ? h[1] : null; };
        const dipakai = new Set();
        POS_C.forEach(p => {
            const r = p[2].map(l => baris(set, 'neraca', l)).find(Boolean);
            const cur = nilai(r, 0), lalu = nilai(r, 1);
            C.push(judulPos(p[0] + ' ' + p[1], p[1], cur));
            if (!cur && !lalu) { C.push(para('Saldo ' + p[1] + ' per tanggal ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar Rp0 dan Rp0. Tidak terdapat saldo pada pos ini.')); return; }
            C.push(para('Saldo ' + p[1] + ' per tanggal ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar ' + rp(cur) + ' dan ' + rp(lalu) + (lalu ? ', mengalami ' + naikTurun(cur - lalu) + ' sebesar ' + fp(pc(cur, lalu)).replace(/[()]/g, '') + ' persen.' : '.')));
            const detil = akrual.filter(a => posAkun(a.kode) === p[0]);
            if (detil.length) {
                const lp = {}; akrualP.forEach(a => { lp[a.kode] = saldoAkun(a); });
                detil.forEach(a => dipakai.add(a.kode));
                C.push(caption('Rincian ' + p[1] + ' TA ' + T + (akrualP.length ? ' dan ' + P : '')),
                    tabel(['KODE / URAIAN', String(T), String(P)], detil.map(a => [a.kode + ' ' + a.nama, fmt(saldoAkun(a)), akrualP.length ? fmt(lp[a.kode] || 0) : '']).concat([{ tebal: true, k: ['Jumlah (sesuai Neraca)', fmt(cur), fmt(lalu)] }]), [58, 21, 21]), spasi());
            }
            C.push(...penjelasan(p[0], true));
        });
        C.push(judul('C.45 Catatan Penting Lainnya Neraca', 3), ...(((manual['C.45'] || '').trim()) ? manual['C.45'].split(/\n+/).map(x => para(x)) : [para('-')]));
        const sisaNeraca = akrual.filter(a => /^[123]/.test(a.kode) && !dipakai.has(a.kode) && !/^(313|391|31)/.test(a.kode) && !posAkun(a.kode));
        if (sisaNeraca.length) C.push(para('[Akun neraca berikut belum terpetakan ke pos C.1-C.44, mohon periksa:]'), tabel(['KODE / URAIAN', String(T)], sisaNeraca.map(a => [a.kode + ' ' + a.nama, fmt(saldoAkun(a))]), [75, 25]), spasi());

        // --- D
        const D = [judul('D. Penjelasan atas Pos-pos Laporan Operasional', 2)];
        const loBar = l => baris(set, 'lo', l, { terakhir: l === 'pos luar biasa' });
        const pakaiD = new Set();
        POS_D.forEach(p => {
            const r = loBar(p[2]), cur = nilai(r, 0), lalu = nilai(r, 1);
            D.push(judulPos(p[0] + ' ' + p[1], p[1], cur));
            if (!cur && !lalu) { D.push(para('Jumlah ' + p[1] + ' untuk periode yang berakhir pada ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar Rp0 dan Rp0. Tidak terdapat transaksi pada pos ini.')); return; }
            D.push(para('Jumlah ' + p[1] + ' untuk periode yang berakhir pada ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar ' + rp(cur) + ' dan ' + rp(lalu) + (lalu ? '. Pos ini mengalami ' + naikTurun(cur - lalu) + ' sebesar ' + fp(pc(cur, lalu)).replace(/[()]/g, '') + ' persen dibandingkan tahun ' + P + '.' : '.')));
            const detil = akrual.filter(a => /^[45]/.test(a.kode) && p[3].some(x => a.kode.startsWith(x)) && !pakaiD.has(a.kode));
            if (detil.length) {
                const lp = {}; akrualP.forEach(a => { lp[a.kode] = (a.kode[0] === '4') ? a.kredit - a.debet : a.debet - a.kredit; });
                detil.forEach(a => pakaiD.add(a.kode));
                D.push(caption('Rincian ' + p[1] + ' TA ' + T + (akrualP.length ? ' dan ' + P : '')),
                    tabel(['KODE / URAIAN', String(T), String(P), '%'], detil.map(a => { const v = (a.kode[0] === '4') ? a.kredit - a.debet : a.debet - a.kredit; return [a.kode + ' ' + a.nama, fmt(v), akrualP.length ? fmt(lp[a.kode] || 0) : '', akrualP.length ? fp(pc(v, lp[a.kode] || 0)) : '']; }).concat([{ tebal: true, k: ['Jumlah (sesuai LO)', fmt(cur), fmt(lalu), fp(pc(cur, lalu))] }]), [52, 20, 20, 8]), spasi());
            }
            D.push(...penjelasan(p[0], true));
        });
        D.push(judul('D.15 Catatan Penting Lainnya Laporan Operasional', 3), ...(((manual['D.15'] || '').trim()) ? manual['D.15'].split(/\n+/).map(x => para(x)) : [para('-')]));
        const sisaLO = akrual.filter(a => /^[45]/.test(a.kode) && !pakaiD.has(a.kode) && !/^42/.test(a.kode));
        if (sisaLO.length) D.push(para('[Akun operasional berikut belum terpetakan ke pos D.2-D.14, mohon periksa:]'), tabel(['KODE / URAIAN', String(T)], sisaLO.map(a => [a.kode + ' ' + a.nama, fmt(a.debet - a.kredit)]), [75, 25]), spasi());

        // --- E
        const E = [judul('E. Penjelasan atas Pos-pos Laporan Perubahan Ekuitas', 2)];
        const lpeBar = l => baris(set, 'lpe', l);
        const posE = [['E.1', 'Ekuitas Awal', 'ekuitas awal'], ['E.2', 'Surplus (Defisit) LO', 'surplus/defisit-lo'], ['E.3', 'Dampak Kumulatif Perubahan Kebijakan/Kesalahan Mendasar', 'dampak kumulatif perubahan kebijakan/kesalahan mendasar'], ['E.4', 'Koreksi yang Menambah/Mengurangi Ekuitas', 'koreksi yang menambah/mengurang'], ['E.5', 'Transaksi Antar Entitas', 'transaksi antar entitas'], ['E.6', 'Ekuitas Akhir', 'ekuitas akhir']];
        posE.forEach(p => {
            const r = lpeBar(p[2]), cur = nilai(r, 0), lalu = nilai(r, 1);
            E.push(judulPos(p[0] + ' ' + p[1], p[1], cur));
            if (!cur && !lalu) { E.push(para(p[1] + ' pada ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar Rp0 dan Rp0.')); return; }
            E.push(para(p[1] + ' pada ' + tglAkhir + ' dan ' + P + ' adalah masing-masing sebesar ' + rp(cur) + ' dan ' + rp(lalu) + '.'));
            if (p[0] === 'E.4' && set.lpe) E.push(tabel(['URAIAN', String(T), String(P)], set.lpe.rows.filter(x => x.v.length && /penyesuaian|koreksi|selisih/.test(x.n) && x.n !== 'koreksi yang menambah/mengurang').map(x => [x.label.trim(), fmt(x.v[0]), fmt(x.v[1])]), [60, 20, 20]), spasi());
            if (p[0] === 'E.5') {
                const ae = akrual.filter(a => /^313/.test(a.kode));
                if (ae.length) E.push(caption('Rincian Transaksi Antar Entitas TA ' + T), tabel(['KODE / URAIAN', String(T)], ae.map(a => [a.kode + ' ' + a.nama, fmt(a.kredit - a.debet)]).concat([{ tebal: true, k: ['Jumlah', fmt(ae.reduce((s, a) => s + a.kredit - a.debet, 0))] }]), [75, 25]), spasi());
            }
            if (p[0] !== 'E.1' && p[0] !== 'E.6') E.push(...penjelasan(p[0], true));
        });
        E.push(judul('E.7 Catatan Penting Lainnya Laporan Perubahan Ekuitas', 3), ...(((manual['E.7'] || '').trim()) ? manual['E.7'].split(/\n+/).map(x => para(x)) : [para('-')]));

        const F = [judul('F. Pengungkapan Penting Lainnya', 2),
        judul('F.1 Kejadian-kejadian setelah Tanggal Neraca', 3), ...(((manual['F.1'] || '').trim()) ? manual['F.1'].split(/\n+/).map(x => para(x)) : [para('[Isi bila ada kejadian penting setelah tanggal neraca; bila tidak ada tulis "Tidak ada"]')]),
        judul('F.2 Pengungkapan Lain-lain', 3), ...(((manual['F.2'] || '').trim()) ? manual['F.2'].split(/\n+/).map(x => para(x)) : [para('-')])];

        // ============ LAMPIRAN
        const L = [judul('VI. LAMPIRAN', 1, { pageBreakBefore: true })];
        const lampiran = [['nercobA', 'Neraca Percobaan Akrual'], ['nercobK', 'Neraca Percobaan Kas']];
        let no = 1;
        lampiran.forEach(([j, nm]) => {
            if (!set[j]) return;
            L.push(judul('Lampiran ' + no++ + '. ' + nm + ' per ' + tglAkhir, 2), tabel(['KODE', 'NAMA AKUN', 'DEBET', 'KREDIT'], set[j].akun.map(a => [a.kode, a.nama, fmt(a.debet), fmt(a.kredit)]).concat([{ tebal: true, k: ['', 'Jumlah', fmt(set[j].akun.reduce((s, a) => s + a.debet, 0)), fmt(set[j].akun.reduce((s, a) => s + a.kredit, 0))] }]), [12, 48, 20, 20], { rata: [0, AlignmentType.LEFT] }));
        });
        if (set.belanja) L.push(judul('Lampiran ' + no++ + '. LRA Belanja per Akun', 2), tabel(['KODE', 'URAIAN', 'ANGGARAN REVISI', 'REALISASI NETTO', '%'], set.belanja.akun.map(a => [a.kode, a.nama, fmt(a.revisi), fmt(a.netto), a.revisi ? (a.netto / a.revisi * 100).toFixed(2) : '-']), [10, 38, 19, 19, 8], { rata: [0, AlignmentType.LEFT] }));
        if (set.pendapatan) L.push(judul('Lampiran ' + no++ + '. LRA Pendapatan per Akun', 2), tabel(['KODE', 'URAIAN', 'ESTIMASI', 'REALISASI NETTO', '%'], set.pendapatan.akun.map(a => [a.kode, a.nama, fmt(a.estimasi), fmt(a.netto), a.estimasi ? (a.netto / a.estimasi * 100).toFixed(2) : '-']), [10, 38, 19, 19, 8], { rata: [0, AlignmentType.LEFT] }));
        L.push(para('[Lampiran lain yang dilampirkan secara manual: Kertas Kerja Telaah LK, LPJ Bendahara, Laporan Saldo Rekening, Rincian Penyusutan Aset Tetap, SHR]', { after: 120 }));

        const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18 })] })] });
        const prop = { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } };
        return new Document({
            creator: 'SiMAB', title: 'Laporan Keuangan ' + T + ' ' + kantor,
            features: { updateFields: true },
            styles: { default: { document: { run: { font: FONT, size: 20 } } }, paragraphStyles: [] },
            sections: [
                { properties: prop, children: sampul },
                { properties: prop, footers: { default: footer }, children: [...depan.flatMap(x => x === 'DAFTAR_ISI' ? daftarIsi() : [x]), ...ringkasan, ...lap, ...A, ...B, ...C, ...D, ...E, ...F, ...L] }
            ]
        });
    }

    // daftar isian manual yang perlu penjelasan (dipakai UI)
    function daftarPenjelasan(set) {
        const hasil = [];
        const S = ringkas(set);
        hasil.push({ id: 'B.1', nama: 'Pendapatan', ada: !!(S.pendReal || S.pendRealL) });
        [['B.3', 'Belanja Pegawai', 'belanja pegawai'], ['B.4', 'Belanja Barang', 'belanja barang'], ['B.5', 'Belanja Modal', 'belanja modal'], ['B.6', 'Belanja Bantuan Sosial', 'belanja bantuan sosial']].forEach(j => { const r = baris(set, 'lra', j[2]); hasil.push({ id: j[0], nama: j[1], ada: !!(nilai(r, 1) || nilai(r, 5)) }); });
        POS_C.forEach(p => { const r = p[2].map(l => baris(set, 'neraca', l)).find(Boolean); hasil.push({ id: p[0], nama: p[1], ada: !!(nilai(r, 0) || nilai(r, 1)) }); });
        POS_D.forEach(p => { const r = baris(set, 'lo', p[2], { terakhir: p[2] === 'pos luar biasa' }); hasil.push({ id: p[0], nama: p[1], ada: !!(nilai(r, 0) || nilai(r, 1)) }); });
        [['E.2', 'Surplus (Defisit) LO'], ['E.4', 'Koreksi'], ['E.5', 'Transaksi Antar Entitas']].forEach(e => hasil.push({ id: e[0], nama: e[1], ada: true }));
        ['B.7', 'C.45', 'D.15', 'E.7', 'F.1', 'F.2'].forEach(id => hasil.push({ id, nama: 'Catatan penting lainnya / pengungkapan', ada: true, bebas: true }));
        return hasil;
    }

    // bahan untuk Jarwo: tiap pos bersaldo + akun pembentuk (tahun ini dan lalu). Hanya angka, tanpa karangan.
    function bahanPenjelasan(set, prev) {
        prev = prev || {};
        const hasil = [], akrual = (set.nercobA && set.nercobA.akun) || [], akrualP = (prev.nercobA && prev.nercobA.akun) || [];
        const mapP = {}; akrualP.forEach(a => { mapP[a.kode] = a; });
        const pref = []; POS_C.forEach(p => p[3].forEach(x => pref.push([x, p[0]]))); pref.sort((a, b) => b[0].length - a[0].length);
        const posAkun = k => { const h = pref.find(x => k.startsWith(x[0])); return h ? h[1] : null; };
        const S = ringkas(set);
        const lra = l => baris(set, 'lra', l);
        const tambah = (id, nama, cur, lalu, akun) => { if (cur || lalu) hasil.push({ id, nama, cur: Math.round(cur), lalu: Math.round(lalu), akun: (akun || []).slice(0, 12) }); };
        const pendP = {}; ((prev.pendapatan && prev.pendapatan.akun) || []).forEach(a => { pendP[a.kode] = a.netto; });
        tambah('B.1', 'Realisasi Pendapatan', S.pendReal, S.pendRealL, ((set.pendapatan && set.pendapatan.akun) || []).map(a => ({ nama: a.nama, cur: Math.round(a.netto), lalu: pendP[a.kode] != null ? Math.round(pendP[a.kode]) : null })));
        const belP = {}; ((prev.belanja && prev.belanja.akun) || []).forEach(a => { belP[a.kode] = a.netto; });
        [['B.3', 'Belanja Pegawai', 'belanja pegawai', '51'], ['B.4', 'Belanja Barang', 'belanja barang', '52'], ['B.5', 'Belanja Modal', 'belanja modal', '53'], ['B.6', 'Belanja Bantuan Sosial', 'belanja bantuan sosial', '57']].forEach(j => {
            const r = lra(j[2]);
            tambah(j[0], j[1], nilai(r, 1), nilai(r, 5), ((set.belanja && set.belanja.akun) || []).filter(a => a.kode.startsWith(j[3])).map(a => ({ nama: a.nama, cur: Math.round(a.netto), lalu: belP[a.kode] != null ? Math.round(belP[a.kode]) : null })));
        });
        POS_C.forEach(p => {
            const r = p[2].map(l => baris(set, 'neraca', l)).find(Boolean);
            tambah(p[0], p[1], nilai(r, 0), nilai(r, 1), akrual.filter(a => posAkun(a.kode) === p[0]).map(a => ({ nama: a.nama, cur: Math.round(saldoAkun(a)), lalu: mapP[a.kode] ? Math.round(saldoAkun(mapP[a.kode])) : null })));
        });
        POS_D.forEach(p => {
            const r = baris(set, 'lo', p[2], { terakhir: p[2] === 'pos luar biasa' });
            const v = a => (a.kode[0] === '4') ? a.kredit - a.debet : a.debet - a.kredit;
            tambah(p[0], p[1], nilai(r, 0), nilai(r, 1), akrual.filter(a => /^[45]/.test(a.kode) && p[3].some(x => a.kode.startsWith(x))).map(a => ({ nama: a.nama, cur: Math.round(v(a)), lalu: mapP[a.kode] ? Math.round(v(mapP[a.kode])) : null })));
        });
        tambah('E.2', 'Surplus (Defisit) LO', S.surplus[0], S.surplus[1], []);
        tambah('E.4', 'Koreksi yang Menambah/Mengurangi Ekuitas', S.koreksi[0], S.koreksi[1], []);
        tambah('E.5', 'Transaksi Antar Entitas', S.antarEntitas[0], S.antarEntitas[1], akrual.filter(a => /^313/.test(a.kode)).map(a => ({ nama: a.nama, cur: Math.round(a.kredit - a.debet), lalu: mapP[a.kode] ? Math.round(mapP[a.kode].kredit - mapP[a.kode].debet) : null })));
        return hasil;
    }

    const API = { JENIS, URUTAN, klasifikasi, tahunDariRows, identitasDariRows, parse, ringkas, periksa, buatDokumen, daftarPenjelasan, bahanPenjelasan, fmt, rp, fp, pc, norm };
    root.LKCore = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
