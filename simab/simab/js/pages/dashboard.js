/**
 * Halaman Dashboard
 * -----------------------------------------------------------------------
 * DIROMBAK supaya hemat kuota baca Firestore: dashboard sekarang cuma
 * menyisakan 6 hal (sesuai permintaan) —
 *   1. Search global (popup pencarian kegiatan)
 *   2. Card Belanja Barang  (akun MAK diawali 52)
 *   3. Card Belanja Modal   (akun MAK diawali 53)
 *   4. Card Maksimum Pencairan PNBP (Sumber Dana PNBP — kolom `sd`, cadangan "(PNBP)" di uraian — & status "Selesai")
 *   5. Card Kegiatan Hari Ini (tglMulai = hari ini)
 *   6. Card Top 3 Perjadin + Grafik Rp/Frek (MAK mengandung 524111/524113)
 *
 * Semua card di atas DIHITUNG DI BROWSER dari 1x baca koleksi 'kegiatan'
 * + 1x baca koleksi 'pok' (dipakai utk Pagu Belanja Barang/Modal) — bukan
 * lagi banyak action GAS terpisah (getDashboardData/getRpdBerjalanData/
 * getDokumenMonitoringData dihapus total, begitu juga card RPD Berjalan,
 * Monitoring Dokumen, Akun Belum Realisasi, dan Data Per Seksi yang lama).
 *
 * CATATAN soal Card Belanja Barang/Modal: Pagu diambil dari koleksi 'pok'
 * (SUM pagu akun berawalan 52/53), Realisasi dari koleksi 'kegiatan' (SUM
 * jumlah kegiatan yang akun MAK-nya berawalan 52/53).
 * CATATAN soal Card Maksimum Pencairan PNBP: tidak ada angka "Pagu MP" di
 * data yang kita punya sekarang, jadi cuma ditampilkan angka Realisasi-nya
 * saja (bukan persen/sisa seperti 2 card di atas).
 * -----------------------------------------------------------------------
 */

// Ambil segmen 6-digit dari kode MAK (itu adalah kode Akun) — dipakai utk
// menentukan kategori 52 (Belanja Barang) / 53 (Belanja Modal).
function getAkunFromMak(mak) {
    const parts = String(mak || '').split('.');
    return parts.find(p => /^\d{6}$/.test(p)) || '';
}

function isPerjadinMak(mak) {
    const s = String(mak || '');
    return s.includes('524111') || s.includes('524113');
}

// Hitung semua card dari data mentah kegiatan+pok (1x baca masing-masing,
// bukan per-card) — inti dari penghematan baca Firestore di halaman ini.
function computeDashboardData(kegiatanRows, pokRows, mpPnbpRows) {
    let paguBarang = 0, paguModal = 0;
    pokRows.forEach(p => {
        const akun = getAkunFromMak(p.kode);
        if (akun.startsWith('52')) paguBarang += Number(p.pagu) || 0;
        else if (akun.startsWith('53')) paguModal += Number(p.pagu) || 0;
    });

    // Pagu MP = SUM jumlah semua tahap di tabel mp_pnbp.
    const paguMP = (mpPnbpRows || []).reduce((a, r) => a + (Number(r.jumlah) || 0), 0);

    let realisasiBarang = 0, realisasiModal = 0, realisasiMP = 0;
    const perjadinCount = {};
    const bulanLabel = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const grafikPerBulan = bulanLabel.map(bulan => ({ bulan, rupiah: 0, frekuensi: 0 }));
    const todayStr = new Date().toISOString().split('T')[0];
    const kegiatanHariIni = [];

    kegiatanRows.forEach(k => {
        const jumlah = Number(k.jumlah) || 0;
        const akun = getAkunFromMak(k.mak);
        if (akun.startsWith('52')) realisasiBarang += jumlah;
        else if (akun.startsWith('53')) realisasiModal += jumlah;

        const uraian = String(k.uraian || '');
        if (kgSumberDana(k) === 'PNBP' && k.status === 'Selesai') {
            realisasiMP += jumlah;
        }

        if (k.tgl_mulai === todayStr) {
            kegiatanHariIni.push(k);
        }

        if (isPerjadinMak(k.mak)) {
            const nama = String(k.pelaksana || '').trim();
            if (nama) perjadinCount[nama] = (perjadinCount[nama] || 0) + 1;

            const d = new Date(k.tgl_mulai);
            if (!isNaN(d.getTime())) {
                grafikPerBulan[d.getMonth()].rupiah += jumlah;
                grafikPerBulan[d.getMonth()].frekuensi += 1;
            }
        }
    });

    const topPerjadin = Object.entries(perjadinCount).sort((a, b) => b[1] - a[1]).slice(0, 3);

    return {
        barang: { pagu: paguBarang, realisasi: realisasiBarang, sisa: paguBarang - realisasiBarang, persen: paguBarang ? realisasiBarang / paguBarang : 0 },
        modal: { pagu: paguModal, realisasi: realisasiModal, sisa: paguModal - realisasiModal, persen: paguModal ? realisasiModal / paguModal : 0 },
        mp: { pagu: paguMP, realisasi: realisasiMP, sisa: paguMP - realisasiMP, persen: paguMP ? realisasiMP / paguMP : 0 },
        kegiatanHariIni,
        topPerjadin,
        grafikPerjadin: grafikPerBulan
    };
}

// ============================================================
// TABEL RPD BERJALAN (di atas grafik Realisasi Perjadin)
// Baris 1-7: TETAP, nilainya SELALU dihitung LIVE (tidak pernah disimpan).
// Baris 8+: manual, tersimpan di tabel 'rpd_berjalan' (kolom uraian+jumlah),
// bisa ditambah/diubah/dihapus lewat UI.
// ============================================================
function computeRpdBerjalanData(kegiatanRows, rpdRows, rpdBerjalanRows) {
    const currentMonth = new Date().getMonth() + 1; // 1-12

    // 'id' rpd sekarang format text "{bulan}_{kodeKantor}" -- cari berdasarkan
    // kolom 'bulan_ke' (angka murni), BUKAN Number(id) lagi. Kalau superadmin
    // lihat gabungan semua kantor, ada >1 baris dgn bulan_ke sama -> dijumlah.
    const rpdBerjalan = rpdRows
        .filter(r => Number(r.bulan_ke) === currentMonth)
        .reduce((a, r) => a + (Number(r.nilai) || 0), 0);

    let sudahSp2d = 0, prosesRM = 0, prosesPNBP = 0, lpt = 0, terlaksana = 0;

    kegiatanRows.forEach(k => {
        const jumlah = Number(k.jumlah) || 0;
        const uraian = String(k.uraian || '');

        // Baris 2: sudah SP2D ATAU sudah ada nomor SPM, bulan berjalan
        // (cek tgl_sp2d, fallback tgl_bayar kalau tgl_sp2d kosong).
        if (k.tgl_sp2d || k.nomor_spm) {
            const tglCek = k.tgl_sp2d || k.tgl_bayar;
            if (tglCek) {
                const d = new Date(tglCek);
                if (!isNaN(d.getTime()) && d.getMonth() + 1 === currentMonth) sudahSp2d += jumlah;
            }
        }

        // Baris 4-7 (semua baris di bawah Deviasi RPD): TANPA filter tanggal/
        // bulan sama sekali — cuma baris 1 (RPD Berjalan) & 2 (Sudah SP2D) yg
        // pakai filter bulan berjalan.
        const sumberDana = kgSumberDana(k);
        if (k.status === 'Terbayar' && sumberDana === 'RM') prosesRM += jumlah;
        if (k.status === 'Terbayar' && sumberDana === 'PNBP') prosesPNBP += jumlah;
        if (k.status === 'LPT') lpt += jumlah;
        if (k.status === 'Terlaksana') terlaksana += jumlah;
    });

    const deviasiRpd = rpdBerjalan - sudahSp2d;

    const fixedRows = [
        { id: '1', uraian: 'RPD Berjalan', jumlah: rpdBerjalan },
        { id: '2', uraian: 'Sudah SP2D', jumlah: sudahSp2d },
        { id: '3', uraian: 'Deviasi RPD', jumlah: deviasiRpd },
        { id: '4', uraian: 'Kegiatan Proses Sakti (RM)', jumlah: prosesRM },
        { id: '5', uraian: 'Kegiatan Proses Sakti (PNBP)', jumlah: prosesPNBP },
        { id: '6', uraian: 'Kegiatan LPT', jumlah: lpt },
        { id: '7', uraian: 'Kegiatan Terlaksana', jumlah: terlaksana }
    ];

    // Baris manual = semua baris di tabel rpd_berjalan yang id-nya BUKAN "1".."7".
    const customRows = rpdBerjalanRows
        .filter(r => !['1', '2', '3', '4', '5', '6', '7'].includes(String(r.id)))
        .map(r => ({ id: r.id, uraian: r.uraian || '', jumlah: Number(r.jumlah) || 0 }));

    // Total Akhir = Deviasi (baris 3) DIKURANGI SEMUA baris di bawahnya —
    // itu baris 4,5,6,7 (Proses Sakti RM/PNBP, LPT, Terlaksana) DAN semua
    // baris manual (8+), bukan cuma baris manual saja.
    const totalAkhir = deviasiRpd - prosesRM - prosesPNBP - lpt - terlaksana - customRows.reduce((a, r) => a + r.jumlah, 0);
    const persenTerhadapRpd = rpdBerjalan ? (totalAkhir / rpdBerjalan * 100) : 0;

    return { fixedRows, customRows, totalAkhir, persenTerhadapRpd, rpdBerjalan };
}

// ============================================================
// TABEL REKAPITULASI SPM (di samping RPD Berjalan)
// Dikelompokkan per Nomor SPM (1 SPM bisa berlaku utk beberapa baris
// kegiatan/pelaksana -> Jumlah dijumlahkan jadi 1 baris rekap per SPM).
// ============================================================
function computeRekapSpmData(kegiatanRows) {
    const grouped = {};
    kegiatanRows.forEach(k => {
        const nomorSpm = String(k.nomor_spm || '').trim();
        if (!nomorSpm) return;
        if (!grouped[nomorSpm]) {
            grouped[nomorSpm] = { nomorSpm, jumlah: 0, tglSp2d: k.tgl_sp2d || '', uraianGabungan: '', adaDokumen: false, adaSpby: false };
        }
        grouped[nomorSpm].jumlah += Number(k.jumlah) || 0;
        if (!grouped[nomorSpm].tglSp2d && k.tgl_sp2d) grouped[nomorSpm].tglSp2d = k.tgl_sp2d;
        // Gabungkan uraian SEMUA baris yg berbagi Nomor SPM yang sama (bukan
        // cuma baris pertama) -- 1 SPM bisa mencakup beberapa baris kegiatan/
        // pelaksana, dan tag SPBy/KKP/SPM bisa saja cuma ada di salah satu
        // baris, bukan yang kebetulan diproses duluan.
        grouped[nomorSpm].uraianGabungan += ' ' + (k.uraian || '');
        // Sama pola: kalau ADA SALAH SATU baris dalam grup ini yg sudah
        // punya dokumen_link/spby_link, dianggap SPM ini "sudah ada" --
        // bukan cuma ngecek baris pertama.
        if (k.dokumen_link) grouped[nomorSpm].adaDokumen = true;
        if (k.spby_link) grouped[nomorSpm].adaSpby = true;
    });

    const rows = Object.values(grouped).map(r => {
        const u = r.uraianGabungan;
        let jenis = '-';
        // toLowerCase() -> nggak peduli besar-kecil huruf (SPBy/Spby/spby/
        // SPBY semua kedeteksi sama; begitu juga KKP/Kkp/kkp, dst).
        const uLower = u.toLowerCase();
        if (uLower.includes('spby')) jenis = 'GUP/TUP';
        else if (uLower.includes('kkp')) jenis = 'GUP KKP';
        else if (uLower.includes('spm')) jenis = 'SPM-LS';
        // Buang angka 0 di depan (mis. "0102" -> "102"); tetap "0" kalau
        // isinya cuma nol semua.
        const nomorSpmBersih = r.nomorSpm.replace(/^0+(?=\d)/, '');
        return { nomorSpm: nomorSpmBersih, jenis, jumlah: r.jumlah, tglSp2d: r.tglSp2d, adaDokumen: r.adaDokumen, adaSpby: r.adaSpby };
    });

    // Terbaru (tgl_sp2d) di paling atas.
    rows.sort((a, b) => new Date(b.tglSp2d || 0) - new Date(a.tglSp2d || 0));
    return rows;
}

function renderRekapSpmTable(rows) {
    return `
        <div class="flex items-center gap-2 mb-3.5" style="min-height:34px;">
            <h3 class="text-[13px] font-semibold whitespace-nowrap" style="color: var(--label);">Rekapitulasi SPM</h3>
            <span id="dash-spm-count" class="text-[11px] whitespace-nowrap" style="color: var(--label-secondary);">${rows.length} SPM</span>
            <input id="dash-spm-search" type="text" placeholder="Cari Nomor SPM..." class="ios-field flex-1 min-w-0" style="font-size: 12.5px; padding: 0.35rem 0.7rem; height:34px;">
            <button id="dash-spm-btnSync" class="btn-ios flex items-center gap-1.5 px-3 text-xs whitespace-nowrap" style="height:34px;" title="Sinkronkan Tgl SP2D dari file Excel MyIntress">
                <i class="fa-solid fa-rotate text-[10px]"></i> Sync MyIntress
            </button>
            <input id="dash-spm-fileInput" type="file" accept=".xlsx,.xls" class="hidden">
        </div>
        <div class="overflow-x-auto rounded-xl flex-1 flex flex-col min-h-0" style="border: 1px solid var(--divider);">
            <div class="overflow-y-auto flex-1 min-h-0">
                <table class="w-full text-[13px] border-collapse">
                    <thead style="background: var(--sidebar-bg);">
                        <tr class="text-left sticky top-0" style="color: var(--label-secondary); background: var(--sidebar-bg);">
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide">Nomor SPM</th>
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide">Jenis</th>
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-right">Jumlah</th>
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-center whitespace-nowrap">Tgl SP2D</th>
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-center whitespace-nowrap" title="Kiri: dokumen SPM &middot; Kanan: dokumen SPBy. Hijau = sudah ada, merah = belum ada.">Dokumen <i class="fa-regular fa-circle-question text-[10px]"></i></th>
                            <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-center w-14">Aksi</th>
                        </tr>
                    </thead>
                    <tbody id="dash-spm-tbody">${renderRekapSpmRows(rows)}</tbody>
                </table>
            </div>
        </div>
    `;
}

function renderRekapSpmRows(rows) {
    if (rows.length === 0) {
        return `<tr><td colspan="6" class="p-4 text-center text-[13px]" style="color: var(--label-secondary);">Tidak ada data.</td></tr>`;
    }
    return rows.map(r => {
        const angkaDok = r.adaDokumen ? 1 : 0;
        const angkaSpby = r.adaSpby ? 1 : 0;
        const warnaDok = angkaDok ? 'var(--ios-green)' : 'var(--ios-red)';
        const warnaSpby = angkaSpby ? 'var(--ios-green)' : 'var(--ios-red)';
        return `
        <tr style="border-top: 1px solid var(--divider);">
            <td class="p-2.5 font-mono text-[12px]" style="color: var(--label);">${escapeHtml(r.nomorSpm)}</td>
            <td class="p-2.5" style="color: var(--label);">${escapeHtml(r.jenis)}</td>
            <td class="p-2.5 text-right whitespace-nowrap" style="color: var(--label);">${formatAngka(r.jumlah)}</td>
            <td class="p-2.5 text-center whitespace-nowrap" style="color: var(--label-secondary);">${r.tglSp2d || '-'}</td>
            <td class="p-2.5 text-center whitespace-nowrap font-mono font-semibold text-[12.5px]">
                <span style="color: ${warnaDok}; cursor:help;" title="Dokumen SPM: ${angkaDok ? 'sudah ada' : 'belum ada'}">${angkaDok}</span><span style="color: var(--label-secondary);"> | </span><span style="color: ${warnaSpby}; cursor:help;" title="Dokumen SPBy: ${angkaSpby ? 'sudah ada' : 'belum ada'}">${angkaSpby}</span>
            </td>
            <td class="p-2.5 text-center">
                <button class="dash-spm-btnDetil transition" data-spm="${escapeHtml(r.nomorSpm)}" style="color: var(--ios-blue);" title="Lihat Detil">
                    <i class="fa-solid fa-magnifying-glass text-xs"></i>
                </button>
            </td>
        </tr>
    `;
    }).join('');
}

function bindRekapSpmEvents(rekapSpmData) {
    document.querySelectorAll('.dash-spm-btnDetil').forEach(btn => {
        btn.onclick = () => bukaPencarianKegiatanGlobal(btn.dataset.spm, true);
    });

    const searchInput = document.getElementById('dash-spm-search');
    if (searchInput) {
        searchInput.oninput = () => {
            const q = searchInput.value.trim().toLowerCase();
            const filtered = q ? rekapSpmData.filter(r => r.nomorSpm.toLowerCase().includes(q)) : rekapSpmData;
            document.getElementById('dash-spm-tbody').innerHTML = renderRekapSpmRows(filtered);
            document.getElementById('dash-spm-count').textContent = `${filtered.length} SPM`;
            document.querySelectorAll('.dash-spm-btnDetil').forEach(btn => {
                btn.onclick = () => bukaPencarianKegiatanGlobal(btn.dataset.spm, true);
            });
        };
    }

    const btnSync = document.getElementById('dash-spm-btnSync');
    const fileInput = document.getElementById('dash-spm-fileInput');
    if (btnSync && fileInput) {
        btnSync.onclick = () => fileInput.click();
        fileInput.onchange = () => {
            if (fileInput.files && fileInput.files[0]) {
                syncMyIntressExcel(fileInput.files[0]);
            }
            fileInput.value = ''; // reset, biar bisa upload file yg sama lagi kalau perlu
        };
    }
}

// ============================================================
// SYNC SiMAB - MyIntress: baca file Excel (kolom L=Nomor SPM mulai baris 6,
// kolom E=Tgl SP2D mulai baris 6), cocokkan Nomor SPM ke kolom nomor_spm
// tabel kegiatan (numerik, nggak peduli beda jumlah nol), update tgl_sp2d
// kalau beda dari yang ada di database.
// ============================================================
function parseExcelDateToDbFormat(value) {
    if (!value) return null;
    const str = String(value).trim();
    // Sudah format yyyy-MM-dd (XLSX kadang otomatis convert kalau sel-nya
    // beneran ber-tipe Date, bukan teks biasa).
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    // Format Excel d/M/yyyy (atau pakai "-") -> yyyy-MM-dd.
    const m = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
        const [, d, mo, y] = m;
        return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return null; // format tanggal tidak dikenali, dilewati
}

async function syncMyIntressExcel(file) {
    const { overlay, popup } = commonOpenOverlay(`
        <h3 style="font-size:16px;font-weight:700;color:var(--label);margin-bottom:14px;">
            <i class="fa-solid fa-rotate mr-2" style="color:#7C3AED;"></i>Sinkronisasi SiMAB &ndash; MyIntress
        </h3>
        <div style="background:var(--field-bg);border-radius:9999px;height:10px;overflow:hidden;margin-bottom:10px;">
            <div id="sync-progressBar" style="height:100%;background:#7C3AED;width:0%;transition:width .2s ease;"></div>
        </div>
        <p id="sync-progressText" style="font-size:13px;color:var(--label-secondary);text-align:center;margin:0;">Membaca file Excel...</p>
    `, 'max-w-sm');

    const progressBar = popup.querySelector('#sync-progressBar');
    const progressText = popup.querySelector('#sync-progressText');

    try {
        const arrayBuffer = await file.arrayBuffer();
        const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        // header:1 -> array-of-array (per baris, per kolom), 0-based index.
        // raw:false + dateNF -> kalau selnya beneran ber-tipe Date, otomatis
        // diformat "yyyy-mm-dd" sekalian di sini.
        const rowsArr = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, dateNF: 'yyyy-mm-dd' });

        // Baris ke-6 Excel (dilihat manusia, 1-based) = index 5 (0-based).
        // Kolom L = index 11, Kolom E = index 4.
        const dataRows = rowsArr.slice(5).filter(r => r && String(r[11] || '').trim());

        if (dataRows.length === 0) {
            progressText.textContent = 'Tidak ada data ditemukan (cek kolom L mulai baris 6).';
            setTimeout(() => overlay.remove(), 2000);
            return;
        }

        progressText.textContent = 'Memuat data kegiatan dari database...';
        await waitSupabaseAuthReady();
        const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktif = await getTahunAktif();
        // SELALU dibatasi kantor+tahun AKTIF SESI INI (termasuk superadmin) —
        // ini alur update data (tgl_sp2d), nomor SPM antar kantor bisa
        // kebetulan sama tapi itu 2 kegiatan yang beda sama sekali.
        const kegiatanRows = await sbFetchAll('kegiatan', 'id, nomor_spm, tgl_sp2d', { kantor_id: kantorAktif, tahun: tahunAktif });

        // Map Nomor SPM (numerik, tanpa nol di depan) -> daftar baris kegiatan yg sesuai.
        const spmMap = {};
        kegiatanRows.forEach(k => {
            if (!k.nomor_spm) return;
            const num = parseInt(String(k.nomor_spm).replace(/\D/g, ''), 10);
            if (isNaN(num)) return;
            if (!spmMap[num]) spmMap[num] = [];
            spmMap[num].push(k);
        });

        const total = dataRows.length;
        let diproses = 0, diupdate = 0, dilewati = 0;

        for (const row of dataRows) {
            diproses++;
            const persen = Math.round((diproses / total) * 100);
            progressBar.style.width = persen + '%';
            progressText.textContent = `Memproses ${diproses} dari ${total} baris... (${diupdate} diperbarui)`;

            const kolomL = String(row[11] || '').trim();
            const kolomE = row[4];

            const matchNomor = kolomL.match(/^0*(\d+)/); // "00007T/538065/2026" -> "7"
            if (!matchNomor) { dilewati++; continue; }
            const nomorSpmExcel = parseInt(matchNomor[1], 10);

            const tglSp2dBaru = parseExcelDateToDbFormat(kolomE);
            if (!tglSp2dBaru) { dilewati++; continue; }

            const kegiatanCocok = spmMap[nomorSpmExcel];
            if (!kegiatanCocok || kegiatanCocok.length === 0) { dilewati++; continue; }

            for (const k of kegiatanCocok) {
                if (k.tgl_sp2d !== tglSp2dBaru) {
                    const { error } = await sb.from('kegiatan').update({ tgl_sp2d: tglSp2dBaru }).eq('id', k.id);
                    if (!error) { diupdate++; k.tgl_sp2d = tglSp2dBaru; }
                }
            }

            // Jeda super singkat tiap beberapa baris, biar progress bar sempat
            // ke-render (bukan freeze total selama loop panjang berjalan).
            if (diproses % 5 === 0) await new Promise(r => setTimeout(r, 0));
        }

        overlay.remove();
        showToast(`Sinkronisasi selesai — ${diupdate} data diperbarui dari ${total} baris Excel (${dilewati} dilewati).`);

        // Refresh seluruh Dashboard biar RPD Berjalan/Rekap SPM/dst ikut
        // update kalau ada tgl_sp2d yg berubah.
        initDashboardPage();
    } catch (e) {
        overlay.remove();
        alert('Gagal sinkronisasi: ' + (e.message || 'Terjadi kesalahan. Pastikan file Excel-nya sesuai format.'));
    }
}

// Card SPM (kanan) mengikuti tinggi ALAMI card RPD Berjalan (kiri) — SATU
// ARAH, bukan grid stretch biasa (yg 2 arah, siapa lebih tinggi jadi
// patokan keduanya). RPD dibiarkan setinggi kontennya sendiri; SPM dipaksa
// PAS segitu (kontennya sendiri scroll ke dalam kalau datanya lebih banyak
// dari itu). Dipanggil ulang tiap kali Dashboard di-render ulang (mis.
// setelah Tambah/Ubah/Hapus baris RPD), jadi otomatis "ngikutin" kalau
// tinggi RPD berubah.
function syncSpmCardHeight() {
    const rpdCard = document.getElementById('dash-rpd-card');
    const spmCard = document.getElementById('dash-spm-card');
    if (!rpdCard || !spmCard) return;

    spmCard.style.height = 'auto'; // reset dulu biar ukur ulang bersih
    requestAnimationFrame(() => {
        const tinggiRpd = rpdCard.offsetHeight;
        spmCard.style.height = tinggiRpd + 'px';
    });
}

async function initDashboardPage() {
    const container = document.getElementById('dashboard-content');
    if (!container) return;

    container.innerHTML = `<div class="flex justify-center mt-10"><i class="fa-solid fa-spinner fa-spin text-2xl" style="color: var(--ios-blue);"></i></div>`;

    try {
        await waitSupabaseAuthReady();

        const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
        const tahunAktif = await getTahunAktif();
        const isSuperadminView = false; // data SELALU mengikuti satker terpilih (superadmin di Kanwil tidak melihat data KPKNL)
        const scopeFilters = isSuperadminView ? { tahun: tahunAktif } : { kantor_id: kantorAktif, tahun: tahunAktif };

        // 1x baca tabel kegiatan + pok + rpd + rpd_berjalan + mp_pnbp, dijalankan bareng.
        // sbFetchAll dipakai (bukan select('*') polos) supaya tidak kena limit
        // 1000 baris default Supabase/PostgREST.
        // 'kegiatan' SENGAJA diambil RAW (semua kantor/tahun) supaya cache
        // global (window.kegiatanRowsCache) tetap lengkap buat halaman lain
        // (Perjadinku/Perbantuan butuh pandangan lintas-kantor by nama). Baru
        // difilter LOKAL di bawah khusus buat perhitungan kartu Dashboard.
        const [kegiatanRowsRaw, pokRows, rpdRows, rpdBerjalanRows, mpPnbpRows] = await Promise.all([
            sbFetchAll('kegiatan'),
            sbFetchAll('pok', '*', scopeFilters),
            sbFetchAll('rpd', '*', scopeFilters),
            sbFetchAll('rpd_berjalan', '*', scopeFilters),
            sbFetchAll('mp_pnbp', '*', scopeFilters)
        ]);

        // Cache dipakai juga oleh pok.js (popup Detil/Rekam/Pelaksana) supaya
        // TIDAK perlu baca ulang tabel kegiatan lagi kalau user lanjut buka
        // halaman POK sesudah ini dalam sesi yang sama.
        window.kegiatanRowsCache = kegiatanRowsRaw;

        // Subset kegiatan sesuai konteks Dashboard (kantor+tahun aktif, kecuali
        // superadmin yang lihat gabungan semua kantor) -- dipakai HANYA utk
        // hitungan kartu di bawah, tidak menimpa cache global di atas.
        const kegiatanRows = kegiatanRowsRaw.filter(k =>
            Number(k.tahun) === tahunAktif && (isSuperadminView || k.kantor_id === kantorAktif)
        );

        const data = computeDashboardData(kegiatanRows, pokRows, mpPnbpRows);
        const rpdBerjalanData = computeRpdBerjalanData(kegiatanRows, rpdRows, rpdBerjalanRows);
        const rekapSpmData = computeRekapSpmData(kegiatanRows);
        const perjadinkuRows = computePerjadinkuData(kegiatanRowsRaw, tahunAktif);
        let extra = null;
        try {
            extra = computeDashboardExtra(kegiatanRows, rpdRows, rekapSpmData, rpdBerjalanData, data);
            // Default: perjalanan MILIK AKUN INI yang sudah terlaksana tapi LPT belum dibuat (sama dengan isi Perjadinku).
            extra.menungguLpt = (perjadinkuRows || []).filter(k => k.status === 'Terlaksana').length;
            extra.lptSemua = false;
        } catch (e) { console.warn('Data tambahan dashboard:', e); }
        container.innerHTML = buildDashboardHtml(data, rpdBerjalanData, rekapSpmData, perjadinkuRows, extra);
        const btnPjd = document.getElementById('dash-pjd-more');
        if (btnPjd) btnPjd.onclick = () => navigate('perjadin');
        container.querySelectorAll('.dash-pjd-lpt').forEach(b => { b.onclick = () => window.lptBukaEditor && window.lptBukaEditor(b.dataset.id); });
        container.querySelectorAll('.dash-pjd-st').forEach(b => { b.onclick = () => window.stBuka && window.stBuka(b.dataset.link, 'Surat Tugas — ' + b.dataset.uraian); });
        initCharts(data);
        try { if (extra) { initChartRpd(extra); bindAksiCepat(); upgradeLptAdmin(kantorAktif, tahunAktif); } } catch (e) { console.warn('Tampilan tambahan dashboard:', e); }
        bindGlobalSearchBar();
        bindRpdBerjalanEvents();
        bindRekapSpmEvents(rekapSpmData);
        syncSpmCardHeight();
        if (window.renderTanggalPenting) window.renderTanggalPenting(container);
    } catch (e) {
        console.error('Dashboard error:', e);
        const errorMsg = e.message || 'Gagal memuat dashboard';
        container.innerHTML = `<div class="text-center mt-10" style="color: var(--ios-red);">❌ ${errorMsg}</div>`;
    }
}

// ============================================
// PERJADIN SAYA (berjalan) -- milik user yang login; Selesai hilang 2 hari setelah tgl SP2D
// ============================================
const PJD_STATUS_URUT = ['Rekam Data', 'Terlaksana', 'LPT', 'Terbayar', 'Selesai'];
const PJD_STATUS_WARNA = {
    'Rekam Data': '#f472b6', 'Terlaksana': '#9ca3af', 'LPT': '#f59e0b', 'Terbayar': '#22c55e', 'Selesai': '#3b82f6'
};
const PJD_BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Sama dengan halaman Perjadinku: pelaksana = nama login, MAK 524111/524113, tahun aktif.
function computePerjadinkuData(kegiatanRowsRaw, tahunAktif) {
    const nama = (localStorage.getItem('nama') || '').trim().toLowerCase();
    if (!nama) return [];
    const hariIni = new Date(); hariIni.setHours(0, 0, 0, 0);
    // Status Selesai tetap tampil sampai 2 hari setelah tanggal SP2D, lalu hilang dari Dashboard.
    const selesaiMasihTampil = (k) => {
        const sp2d = new Date(k.tgl_sp2d);
        if (!k.tgl_sp2d || isNaN(sp2d.getTime())) return false;
        sp2d.setHours(0, 0, 0, 0);
        return Math.round((hariIni - sp2d) / 86400000) <= 2;
    };
    return (kegiatanRowsRaw || [])
        .filter(k => {
            const mak = String(k.mak || '');
            return String(k.pelaksana || '').trim().toLowerCase() === nama
                && (mak.includes('524111') || mak.includes('524113'))
                && Number(k.tahun) === Number(tahunAktif)
                && PJD_STATUS_URUT.includes(k.status)
                && (k.status !== 'Selesai' || selesaiMasihTampil(k));
        })
        .sort((a, b) => String(a.tgl_mulai || '').localeCompare(String(b.tgl_mulai || '')));
}

function pjdRentang(g, h) {
    const a = new Date(g), b = new Date(h || g);
    if (isNaN(a.getTime())) return '';
    const dd = d => String(d.getDate()).padStart(2, '0');
    const f = d => `${dd(d)} ${PJD_BLN[d.getMonth()]}`;
    if (isNaN(b.getTime()) || a.toDateString() === b.toDateString()) return `${f(a)} ${a.getFullYear()}`;
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${dd(a)}–${dd(b)} ${PJD_BLN[a.getMonth()]} ${a.getFullYear()}`;
    return `${f(a)} – ${f(b)} ${b.getFullYear()}`;
}

function renderPerjadinkuCard(rows) {
    if (!rows || !rows.length) return '';
    const MAKS = 3;
    const item = k => {
        const idx = PJD_STATUS_URUT.indexOf(k.status);
        const warna = PJD_STATUS_WARNA[k.status] || '#9ca3af';
        const seg = PJD_STATUS_URUT.map((st, i) => `<div style="flex:1;display:flex;flex-direction:column;gap:4px;min-width:0">
                <div style="height:6px;border-radius:99px;background:${i <= idx ? warna : 'var(--divider)'}"></div>
                <div style="font-size:10px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${i === idx ? 'font-weight:700;color:var(--label)' : 'color:var(--label-secondary)'}">${st}</div>
            </div>`).join('');
        const jml = Number(k.jumlah) || 0;
        return `<div class="pb-3.5" style="border-bottom: 1px solid var(--divider);">
            <div class="flex items-start justify-between gap-3 mb-2">
                <div class="min-w-0">
                    <div class="text-[13px] font-medium" style="color: var(--label);">${k.st_link
                        ? `<button type="button" class="dash-pjd-st text-left hover:underline" style="color: var(--ios-blue);" data-link="${escapeHtml(k.st_link)}" data-uraian="${escapeHtml(k.uraian || '')}" title="Lihat PDF Surat Tugas">${escapeHtml(k.uraian || '-')}</button>`
                        : escapeHtml(k.uraian || '-')}</div>
                    <div class="text-[11px] mt-0.5" style="color: var(--label-secondary);">${escapeHtml(k.tujuan || '-')} &middot; ${escapeHtml(pjdRentang(k.tgl_mulai, k.tgl_selesai))}${jml ? ' &middot; ' + jml.toLocaleString('id-ID') : ''}</div>
                </div>
                <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap" style="background:${warna}22;color:${warna};">${escapeHtml(k.status)}</span>
            </div>
            <div style="display:flex;gap:4px">${seg}</div>
            <div class="mt-2 flex justify-end"><button type="button" class="dash-pjd-lpt text-[11px] font-semibold px-2.5 py-1 rounded-lg" style="background:var(--ios-blue);color:#fff;" data-id="${escapeHtml(k.id)}" title="Susun konsep Laporan Pelaksanaan Tugas (bisa diunduh .docx)"><i class="fa-solid fa-file-pen mr-1"></i>Generate LPT</button></div>
        </div>`;
    };
    const sisa = rows.length - MAKS;
    return `<div class="ios-panel p-5">
        <div class="flex items-center justify-between mb-3.5">
            <h3 class="text-[13px] font-semibold" style="color: var(--label);">Perjalanan Dinas Saya <span class="font-normal" style="color: var(--label-secondary);">&middot; ${rows.length} berjalan</span></h3>
            <button type="button" id="dash-pjd-more" class="text-[12px] font-semibold" style="color: var(--ios-blue);">Lebih banyak${sisa > 0 ? ' (+' + sisa + ')' : ''} <i class="fa-solid fa-chevron-right text-[10px]"></i></button>
        </div>
        <div class="space-y-3.5">${rows.slice(0, MAKS).map(item).join('')}</div>
    </div>`;
}

// ============================================================
// DATA TAMBAHAN UNTUK TAMPILAN BARU (hanya membaca, tidak mengubah data apa pun)
// ============================================================
function computeDashboardExtra(kegiatanRows, rpdRows, rekapSpmData, rpdBerjalanData, data) {
    // Alur perjalanan dinas: posisi saat ini tiap baris (per pelaksana) menurut status
    const alur = PJD_STATUS_URUT.map(st => ({ status: st, jumlah: 0 }));
    let totalPjd = 0;
    kegiatanRows.forEach(k => {
        if (!isPerjadinMak(k.mak)) return;
        const a = alur.find(x => x.status === k.status);
        if (a) { a.jumlah++; totalPjd++; }
    });
    // Realisasi vs RPD per bulan (kumulatif). Realisasi = jumlah kegiatan yang tgl SP2D/bayarnya jatuh di bulan itu.
    const rpdBulan = new Array(12).fill(0), realBulan = new Array(12).fill(0);
    (rpdRows || []).forEach(r => { const b = Number(r.bulan_ke); if (b >= 1 && b <= 12) rpdBulan[b - 1] += Number(r.nilai) || 0; });
    kegiatanRows.forEach(k => {
        if (!(k.tgl_sp2d || k.nomor_spm)) return;
        const d = new Date(k.tgl_sp2d || k.tgl_bayar);
        if (!isNaN(d.getTime())) realBulan[d.getMonth()] += Number(k.jumlah) || 0;
    });
    const kum = a => { let t = 0; return a.map(v => (t += v)); };
    const bulanIni = new Date().getMonth();
    const rpdKum = kum(rpdBulan), realKum = kum(realBulan).map((v, i) => i <= bulanIni ? v : null);
    // Hitungan "perlu tindakan"
    const menungguLpt = (alur.find(x => x.status === 'Terlaksana') || {}).jumlah || 0;
    const spmBelumSp2d = (rekapSpmData || []).filter(r => !r.tglSp2d).length;
    const paguTotal = (data.barang.pagu || 0) + (data.modal.pagu || 0);
    const realTotal = (data.barang.realisasi || 0) + (data.modal.realisasi || 0);
    return { alur, totalPjd, rpdKum, realKum, menungguLpt, spmBelumSp2d,
        persenTotal: paguTotal ? realTotal / paguTotal : 0, deviasi: rpdBerjalanData ? (rpdBerjalanData.fixedRows[2] || {}).jumlah : null,
        adaRpd: rpdKum[11] > 0 };
}

function renderSapaPerluTindakan(extra) {
    const jam = new Date().getHours();
    const sapa = jam < 11 ? 'Selamat pagi' : jam < 15 ? 'Selamat siang' : jam < 18 ? 'Selamat sore' : 'Selamat malam';
    const nama = (localStorage.getItem('nama') || '').trim().split(/\s+/)[0] || '';
    const tgl = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const jml = (extra.menungguLpt ? 1 : 0) + (extra.spmBelumSp2d ? 1 : 0);
    const ringkas = (extra.persenTotal ? `Realisasi belanja barang dan modal tahun ini ${(extra.persenTotal * 100).toFixed(0)}% dari pagu. ` : '')
        + (jml ? `Ada ${jml} hal yang menunggu.` : 'Tidak ada yang tertunda saat ini.');
    const kotak = (id, warna, bg, bd, angka, judul, ket) => `<button type="button" id="${id}" class="text-left rounded-2xl p-3.5 flex flex-col gap-1" style="background:${bg};border:1px solid ${bd};">
            <span class="text-[24px] font-bold leading-none" style="color:${warna};">${angka}</span>
            <span class="text-[12.5px] font-semibold" style="color:var(--label);">${judul}</span>
            <span class="text-[11px]" style="color:var(--label-secondary);">${ket}</span></button>`;
    const dev = extra.deviasi;
    return `<div id="dash-sapa" class="flex flex-col lg:flex-row gap-4">
        <div class="rounded-3xl p-6 text-white flex flex-col justify-center gap-1.5 lg:flex-1" style="background: radial-gradient(circle at 12% 0%, #ff8aa8 0%, rgba(255,138,168,0) 45%), linear-gradient(135deg, #6a4cff 0%, #4d86e8 70%, #3aa0d6 100%);">
            <div class="text-[12.5px]" style="color:#f1eeff;">${escapeHtml(tgl)}</div>
            <div class="text-[26px] font-bold leading-tight">${sapa}${nama ? ', ' + escapeHtml(nama) : ''}.</div>
            <div class="text-[13px] leading-relaxed" style="color:#f4f2ff;max-width:440px;">${escapeHtml(ringkas)}</div>
        </div>
        <div class="ios-panel p-4 lg:flex-[1.4] flex flex-col gap-3">
            <div class="text-[14px] font-bold" style="color:var(--label);">Perlu tindakan</div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                ${kotak('dash-aksi-lpt', '#8a4b00', '#fff6e6', '#f6dcaa', extra.menungguLpt, 'LPT Anda belum dibuat', 'Perjalanan Anda yang sudah terlaksana')}
                ${kotak('dash-aksi-spm', '#0a4bb5', '#eaf1ff', '#c5d8fa', extra.spmBelumSp2d, 'SPM belum SP2D', 'Belum ada tanggal SP2D')}
                ${dev === null || dev === undefined ? '' : kotak('dash-aksi-rpd', dev > 0 ? '#a5222a' : '#14733c', dev > 0 ? '#fdecee' : '#e3f6ea', dev > 0 ? '#f5c3c8' : '#bfe5cc', 'Rp ' + formatAngka(Math.abs(dev)), dev > 0 ? 'RPD bulan ini belum tercapai' : 'Melampaui RPD bulan ini', 'Deviasi RPD berjalan')}
            </div>
        </div>
    </div>`;
}

function renderAlurPerjadin(extra) {
    const maks = Math.max(1, ...extra.alur.map(a => a.jumlah));
    const wr = ['#9db8ee', '#7a9fe6', '#5a86e0', '#3d6fd6', '#0a4bb5'];
    const baris = extra.alur.map((a, i) => `<div>
            <div class="flex justify-between text-[12.5px] mb-1"><span class="font-semibold" style="color:var(--label);">${escapeHtml(a.status)}</span><span style="color:var(--label-secondary);">${a.jumlah}</span></div>
            <div class="h-2.5 rounded-full" style="background:var(--field-bg);"><div class="h-2.5 rounded-full" style="width:${(a.jumlah / maks * 100).toFixed(0)}%;background:${wr[i]};"></div></div></div>`).join('');
    return `<div class="ios-panel p-5"><h3 class="text-[13px] font-semibold" style="color:var(--label);">Alur Perjalanan Dinas</h3>
        <div class="text-[11.5px] mt-0.5 mb-3.5" style="color:var(--label-secondary);">Posisi ${extra.totalPjd} pelaksana saat ini, menurut status</div>
        <div class="space-y-3">${baris}</div></div>`;
}

function renderGrafikRpdCard() {
    return `<div class="ios-panel p-5"><h3 class="text-[13px] font-semibold" style="color:var(--label);">Realisasi dibanding RPD</h3>
        <div class="text-[11.5px] mt-0.5 mb-3.5" style="color:var(--label-secondary);">Kumulatif per bulan; realisasi dihitung dari tanggal SP2D</div>
        <div style="position:relative;height:260px;"><canvas id="chartRpdRealisasi"></canvas></div></div>`;
}

function initChartRpd(extra) {
    const el = document.getElementById('chartRpdRealisasi');
    if (!el || typeof Chart === 'undefined') return;
    const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    new Chart(el, { type: 'line', data: { labels, datasets: [
        { label: 'Target RPD', data: extra.rpdKum, borderColor: '#8d90a8', borderDash: [6, 5], borderWidth: 2, pointRadius: 0, tension: 0.25 },
        { label: 'Realisasi', data: extra.realKum, borderColor: '#0a62d6', backgroundColor: 'rgba(10,98,214,0.10)', fill: true, borderWidth: 3, pointRadius: 3, tension: 0.25, spanGaps: false }
    ] }, options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => c.dataset.label + ': Rp ' + Math.round(c.parsed.y || 0).toLocaleString('id-ID') } } },
        scales: { y: { ticks: { callback: v => v >= 1e9 ? (v / 1e9) + ' M' : v >= 1e6 ? (v / 1e6) + ' jt' : v } } } } });
}

// Admin/superadmin: angka LPT diganti dengan angka yang sama persis dengan halaman Pengingat LPT (semua pegawai di kantor ini).
async function upgradeLptAdmin(kantor, tahun) {
    if (localStorage.getItem('superadmin') !== '1' && localStorage.getItem('admin') !== '1') return;
    try {
        const { data, error } = await sb.rpc('fn_pengingat_lpt_daftar', { p_kantor: kantor, p_tahun: tahun, p_batas: 3 });
        if (error || !Array.isArray(data)) return;
        const b = document.getElementById('dash-aksi-lpt'); if (!b) return;
        const jml = data.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
        const sp = b.querySelectorAll('span');
        sp[0].textContent = jml;
        sp[1].textContent = 'LPT belum masuk';
        sp[2].textContent = data.length + ' pegawai, lewat 3 hari setelah selesai';
        b.onclick = () => navigate('pengingat');
    } catch (e) { /* tetap pakai angka milik akun ini */ }
}

function bindAksiCepat() {
    const klik = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    klik('dash-aksi-lpt', () => navigate('perjadin'));
    const gulir = (sel) => () => { const el = document.querySelector(sel); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    klik('dash-aksi-spm', gulir('#dash-spm-card'));
    klik('dash-aksi-rpd', gulir('#dash-rpd-card'));
}

function buildDashboardHtml(data, rpdBerjalanData, rekapSpmData, perjadinkuRows, extra) {
    const T = (id) => (typeof window.dashKartuTampil === 'function') ? window.dashKartuTampil(id) : true;
    const kolomLg = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5' };
    const baris = (items, kelas, lgMax) => {
        const isi = items.filter(i => i[0]).map(i => i[1]);
        if (!isi.length) return '';
        return `<div class="grid grid-cols-1 ${lgMax === 5 ? 'md:grid-cols-2' : ''} ${kolomLg[Math.min(isi.length, lgMax)]} gap-4 ${kelas}">${isi.join('')}</div>`;
    };
    const cari = T('cari') ? `
            <div class="ios-panel p-3.5">
                <div class="flex items-center gap-2">
                    <div class="relative flex-1">
                        <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px]" style="color: var(--label-secondary);"></i>
                        <input id="dash-globalSearchBox" type="text"
                            placeholder="Cari kegiatan (uraian/No ST, pelaksana, tujuan, tanggal, status, atau nomor SPM)..."
                            class="ios-field" style="padding-left: 2.4rem;">
                    </div>
                    <button id="dash-btnGlobalSearch" class="btn-ios flex items-center gap-2 px-4 py-2.5 text-sm whitespace-nowrap">
                        <i class="fa-solid fa-magnifying-glass text-xs"></i> Cari
                    </button>
                </div>
            </div>` : '';
    const hariIni = `<div class="ios-panel p-5 flex flex-col">
                    <h3 class="text-[13px] font-semibold mb-3.5" style="color: var(--label);">Kegiatan Hari Ini</h3>
                    <div class="space-y-3 overflow-y-auto max-h-48 pr-1">
                        ${data.kegiatanHariIni.length
                            ? data.kegiatanHariIni.map(item => `<div class="pb-2.5" style="border-bottom: 1px solid var(--divider);"><div class="text-[13px] font-medium" style="color: var(--label);">${escapeHtml(item.uraian)}</div><div class="text-[10.5px] mt-0.5" style="color: var(--label-secondary);">${escapeHtml(item.pelaksana)} &middot; ${escapeHtml(item.tujuan)}</div></div>`).join('')
                            : `<div class="flex flex-col items-center gap-1.5 py-2" style="color: var(--label-secondary); opacity:.75;"><i class="fa-regular fa-calendar-check text-xl"></i><div class="text-[11.5px]">Tidak ada kegiatan</div></div>`}
                    </div>
                </div>`;
    const barisAtas = baris([
        [T('barang'), `<div class="ios-panel p-5">${renderBelanjaCard('Belanja Barang', data.barang)}</div>`],
        [T('modal'), `<div class="ios-panel p-5">${renderBelanjaCard('Belanja Modal', data.modal)}</div>`],
        [T('mp'), `<div class="ios-panel p-5">${renderBelanjaCard('Maksimum Pencairan PNBP', data.mp)}</div>`],
        [T('hariini'), hariIni],
        [T('top'), `<div class="ios-panel p-5">${renderTopPerjadin(data.topPerjadin)}</div>`]
    ], '', 5);
    const kartuPerjadinku = T('perjadinku') ? renderPerjadinkuCard(perjadinkuRows) : '';
    const barisTengah = baris([
        [T('rpd'), `<div id="dash-rpd-card" class="ios-panel p-5">${renderRpdBerjalanTable(rpdBerjalanData)}</div>`],
        [T('spm'), `<div id="dash-spm-card" class="ios-panel p-5 flex flex-col">${renderRekapSpmTable(rekapSpmData)}</div>`]
    ], 'items-start', 2);
    const barisGrafik = baris([
        [T('grafikrp'), `<div class="ios-panel p-5"><h3 class="text-[13px] font-semibold mb-3.5" style="color: var(--label);">Grafik Realisasi Perjalanan Dinas (Rp)</h3><canvas id="chartRp"></canvas></div>`],
        [T('grafikfrek'), `<div class="ios-panel p-5"><h3 class="text-[13px] font-semibold mb-3.5" style="color: var(--label);">Grafik Realisasi Perjalanan Dinas (Frek)</h3><canvas id="chartFrek"></canvas></div>`]
    ], '', 2);
    const sapa = (T('sapa') && extra) ? renderSapaPerluTindakan(extra) : '';
    const barisAlurRpd = extra ? baris([
        [T('grafikrpd') && extra.adaRpd, renderGrafikRpdCard()],
        [T('alur') && extra.totalPjd > 0, renderAlurPerjadin(extra)]
    ], '', 2) : '';
    const semua = sapa + cari + barisAtas + kartuPerjadinku + barisTengah + barisAlurRpd + barisGrafik;
    return `
        <div class="space-y-6">
            ${semua || `<div class="ios-panel p-8 text-center text-sm" style="color: var(--label-secondary);"><i class="fa-solid fa-table-cells-large text-2xl mb-2"></i><div>Semua kartu disembunyikan.</div><div class="mt-1">Aktifkan lewat Pengaturan &rsaquo; Tampilan Dashboard.</div></div>`}
        </div>
    `;
}

function renderRpdBerjalanTable(d) {
    const persen = d.persenTerhadapRpd;
    const warnaTotal = (persen >= -5 && persen <= 5) ? 'var(--ios-green)' : 'var(--ios-red)';

    const fixedRowsHtml = d.fixedRows.map(r => `
        <tr style="border-top: 1px solid var(--divider);">
            <td class="p-2.5" style="color: var(--label);">${escapeHtml(r.uraian)}</td>
            <td class="p-2.5 text-right" style="color: var(--label);">${formatAngka(r.jumlah)}</td>
            <td class="p-2.5 text-center" style="color: var(--label-secondary);">-</td>
        </tr>
    `).join('');

    const customRowsHtml = d.customRows.map(r => `
        <tr style="border-top: 1px solid var(--divider);" data-id="${r.id}">
            <td class="p-2.5 dash-rpdb-uraian" style="color: var(--label);">${escapeHtml(r.uraian)}</td>
            <td class="p-2.5 text-right dash-rpdb-jumlah" style="color: var(--label);">${formatAngka(r.jumlah)}</td>
            <td class="p-2.5 text-center whitespace-nowrap">
                <button class="dash-rpdb-btnEdit mr-2 transition" style="color: var(--ios-blue);" title="Ubah"><i class="fa-solid fa-pen text-xs"></i></button>
                <button class="dash-rpdb-btnDelete transition" style="color: var(--ios-red);" title="Hapus"><i class="fa-solid fa-trash text-xs"></i></button>
            </td>
        </tr>
    `).join('');

    return `
        <div class="flex items-center justify-between mb-3.5" style="min-height:34px;">
            <h3 class="text-[13px] font-semibold" style="color: var(--label);">RPD Berjalan</h3>
            <button id="dash-rpdb-btnTambah" class="btn-ios flex items-center gap-1.5 px-3 text-xs" style="height:34px;">
                <i class="fa-solid fa-plus text-[10px]"></i> Tambah Baris
            </button>
        </div>
        <div class="overflow-x-auto rounded-xl" style="border: 1px solid var(--divider);">
            <table class="w-full text-[13px] border-collapse">
                <thead style="background: var(--sidebar-bg);">
                    <tr class="text-left" style="color: var(--label-secondary);">
                        <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide">Uraian</th>
                        <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-right">Jumlah</th>
                        <th class="p-2.5 font-medium text-[11px] uppercase tracking-wide text-center w-24">Aksi</th>
                    </tr>
                </thead>
                <tbody id="dash-rpdb-tbody">
                    ${fixedRowsHtml}
                    ${customRowsHtml}
                    <tr style="border-top: 1.5px solid var(--divider); background: var(--sidebar-bg);" title="Selisih terhadap RPD. Hijau bila dalam batas 5%, merah bila lebih.">
                        <td class="p-2.5 font-semibold" style="color: var(--label);">Total Akhir <span class="text-[10.5px] font-medium px-1.5 py-0.5 rounded-full ml-1" style="background:${warnaTotal === 'var(--ios-green)' ? 'var(--ios-green-tint)' : 'rgba(255,59,48,0.12)'}; color:${warnaTotal};">${warnaTotal === 'var(--ios-green)' ? 'Sesuai RPD' : 'Selisih dari RPD'}</span></td>
                        <td class="p-2.5 text-right font-semibold" style="color: ${warnaTotal};">${formatAngka(d.totalAkhir)} <span class="text-[11px] font-normal">(${persen.toFixed(2)}%)</span></td>
                        <td class="p-2.5"></td>
                    </tr>
                </tbody>
            </table>
        </div>
    `;
}

function bindRpdBerjalanEvents() {
    const btnTambah = document.getElementById('dash-rpdb-btnTambah');
    if (btnTambah) btnTambah.onclick = () => openRpdBerjalanRowForm();

    document.querySelectorAll('.dash-rpdb-btnEdit').forEach(btn => {
        btn.onclick = () => {
            const tr = btn.closest('tr');
            const id = tr.dataset.id;
            const uraian = tr.querySelector('.dash-rpdb-uraian').textContent;
            const jumlah = tr.querySelector('.dash-rpdb-jumlah').textContent.replace(/\./g, '');
            openRpdBerjalanRowForm({ id, uraian, jumlah });
        };
    });

    document.querySelectorAll('.dash-rpdb-btnDelete').forEach(btn => {
        btn.onclick = () => {
            const tr = btn.closest('tr');
            const id = tr.dataset.id;
            const uraian = tr.querySelector('.dash-rpdb-uraian').textContent;
            hapusRpdBerjalanRow(id, uraian);
        };
    });
}

function openRpdBerjalanRowForm(existing) {
    const isEdit = !!existing;
    const { overlay, popup } = commonOpenOverlay(`
        <h3 class="text-[16px] font-semibold mb-3" style="color: var(--label);">${isEdit ? 'Ubah' : 'Tambah'} Baris RPD Berjalan</h3>
        <div class="space-y-3.5">
            <div>
                <label class="ios-label block mb-1.5">Uraian</label>
                <input id="rpdb-uraian" type="text" value="${isEdit ? escapeHtml(existing.uraian) : ''}" class="ios-field">
            </div>
            <div>
                <label class="ios-label block mb-1.5">Jumlah</label>
                <input id="rpdb-jumlah" type="text" value="${isEdit ? Number(existing.jumlah).toLocaleString('id-ID') : ''}"
                    oninput="this.value = formatRibuan(this.value)" class="ios-field text-right">
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-5">
            <button id="rpdb-cancel" class="btn-ios-secondary px-4 py-2 text-sm">Batal</button>
            <button id="rpdb-save" class="btn-ios px-4 py-2 text-sm">
                <i class="fa-solid fa-floppy-disk mr-1"></i> Simpan
            </button>
        </div>
    `, 'max-w-md');

    popup.querySelector('#rpdb-cancel').onclick = () => overlay.remove();
    popup.querySelector('#rpdb-save').onclick = async function () {
        const btn = this;
        const uraian = popup.querySelector('#rpdb-uraian').value.trim();
        const jumlah = Number(popup.querySelector('#rpdb-jumlah').value.replace(/\./g, '')) || 0;

        if (!uraian) { alert('Uraian tidak boleh kosong.'); return; }

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Menyimpan...';
        try {
            await waitSupabaseAuthReady();
            const kantorAktif = (typeof getKantorAktif === 'function') ? getKantorAktif() : '';
            const tahunAktif = await getTahunAktif();
            if (isEdit) {
                const { error } = await sb.from('rpd_berjalan').update({ uraian, jumlah }).eq('id', existing.id);
                if (error) throw new Error(error.message);
            } else {
                const { error } = await sb.from('rpd_berjalan').insert({
                    id: kgGenerateRandomId(10), uraian, jumlah,
                    kantor_id: kantorAktif, tahun: tahunAktif
                });
                if (error) throw new Error(error.message);
            }
            overlay.remove();
            showToast('Baris berhasil disimpan');
            initDashboardPage();
        } catch (e) {
            alert('Gagal menyimpan: ' + (e.message || e));
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-1"></i> Simpan';
        }
    };
}

async function hapusRpdBerjalanRow(id, uraian) {
    if (!confirm(`Hapus baris "${uraian}"?`)) return;
    try {
        await waitSupabaseAuthReady();
        const { error } = await sb.from('rpd_berjalan').delete().eq('id', id);
        if (error) throw new Error(error.message);
        showToast('Baris berhasil dihapus');
        initDashboardPage();
    } catch (e) {
        alert('Gagal menghapus: ' + (e.message || e));
    }
}

function initCharts(data) {
    const labels = data.grafikPerjadin.map(d => d.bulan);
    if (document.getElementById('chartRp')) new Chart(document.getElementById('chartRp'), { type: 'line', data: { labels, datasets: [{ label: 'Rupiah', data: data.grafikPerjadin.map(d => d.rupiah), borderColor: '#0071E3', backgroundColor: 'rgba(0,113,227,0.08)', fill: true, tension: 0.3 }] } });
    if (document.getElementById('chartFrek')) new Chart(document.getElementById('chartFrek'), { type: 'bar', data: { labels, datasets: [{ label: 'Frekuensi', data: data.grafikPerjadin.map(d => d.frekuensi), backgroundColor: '#0071E3', borderRadius: 4 }] } });
}

function renderBelanjaCard(t, d) {
    const p = (d.persen * 100).toFixed(2);
    const pBar = Math.min(Number(p), 100);
    // Warna menandai kondisi pagu: hijau aman, kuning mendekati habis (>=90%), merah habis (>=100%).
    const warna = Number(p) >= 100 ? 'var(--ios-red)' : (Number(p) >= 90 ? 'var(--ios-amber)' : 'var(--ios-green)');
    return `<div>
        <h3 class="text-[13px] font-semibold mb-2.5" style="color: var(--label);" title="Hijau: aman &middot; Kuning: sudah &ge; 90% &middot; Merah: &ge; 100%">${t}</h3>
        <div class="flex items-center gap-3 mb-3.5">
            <svg role="img" aria-label="${p} persen" width="64" height="64" viewBox="0 0 84 84" class="shrink-0"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--field-bg)" stroke-width="10"/><circle cx="42" cy="42" r="34" fill="none" stroke="${warna}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(pBar / 100 * 213.6).toFixed(1)} 213.6" transform="rotate(-90 42 42)"/></svg>
            <div class="text-[26px] font-semibold leading-none" style="color: ${warna};">${p}%</div>
        </div>
        <div class="text-[11px]" style="color: var(--label-secondary);">Realisasi: ${formatAngka(d.realisasi)}</div>
        <div class="mt-1.5 flex items-baseline justify-between gap-2"><span class="text-[11px]" style="color: var(--label-secondary);">Sisa</span><span class="text-[15px] font-bold" style="color: ${Number(d.sisa) < 0 ? 'var(--ios-red)' : 'var(--label)'};">${formatAngka(d.sisa)}</span></div>
    </div>`;
}

function renderTopPerjadin(l) {
    if (!l.length) {
        return `<h3 class="text-[13px] font-semibold mb-3.5" style="color: var(--label);">Top 3 Perjadin</h3><div class="text-[12.5px] text-center py-4" style="color: var(--label-secondary);">Belum ada data.</div>`;
    }
    return `<h3 class="text-[13px] font-semibold mb-3.5" style="color: var(--label);">Top 3 Perjadin</h3><div class="space-y-2.5">${l.slice(0, 3).map((i, idx) => `<div class="flex items-center justify-between"><div class="text-[12.5px]" style="color: var(--label);">${idx + 1}. ${escapeHtml(i[0])}</div><div class="text-[12.5px] font-semibold" style="color: var(--ios-blue);">${i[1]}x</div></div>`).join('')}</div>`;
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatAngka(n) {
    return Math.round(Number(n) || 0).toLocaleString('id-ID');
}

window.initDashboardPage = initDashboardPage;

// ============================================================
// Global search (di atas kartu-kartu dashboard) — cari kegiatan langsung
// dari koleksi Firestore 'kegiatan' (lihat dashboard-search.js untuk isi
// popup-nya, yang meng-reuse logic kegiatan.js apa adanya).
// ============================================================
function bindGlobalSearchBar() {
    const box = document.getElementById('dash-globalSearchBox');
    const btn = document.getElementById('dash-btnGlobalSearch');
    if (!box || !btn) return;

    const runGlobalSearch = () => {
        const term = box.value.trim();
        if (!term) {
            alert('Masukkan kata kunci pencarian terlebih dahulu.');
            return;
        }
        if (typeof window.bukaPencarianKegiatanGlobal === 'function') {
            window.bukaPencarianKegiatanGlobal(term);
        } else {
            console.error('bukaPencarianKegiatanGlobal() tidak ditemukan — pastikan dashboard-search.js dimuat.');
        }
    };

    btn.onclick = runGlobalSearch;
    box.onkeydown = (e) => { if (e.key === 'Enter') runGlobalSearch(); };
}
