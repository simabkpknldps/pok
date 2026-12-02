/* js/tema.js — pemilih tema tampilan SiMAB. Pilihan tersimpan di peramban (localStorage "simab_tema"). */
(function () {
    var DAFTAR = [
        { id: 'teal', nama: 'Teal Kaca', ket: 'Kaca, hijau kebiruan', bg: 'linear-gradient(165deg,#8CCFCB,#DDEFEE 60%,#F2F9F8)', aksen: '#0F7B86' },
        { id: 'senja', nama: 'Senja', ket: 'Kaca, ungu & jingga lembut', bg: 'linear-gradient(165deg,#C9B2F0,#F7DDE7 60%,#FDEBDD)', aksen: '#7A4FD8' },
        { id: 'samudra', nama: 'Samudra', ket: 'Kaca, biru laut', bg: 'linear-gradient(165deg,#8DB8F2,#DCE8FA 60%,#EFF5FC)', aksen: '#1F6FEB' },
        { id: 'pixel', nama: 'Pixel', ket: 'Retro 8-bit, sudut kotak', bg: 'linear-gradient(45deg,#8FD3F4 50%,#B5E4F8 50%) 0 0/12px 12px', aksen: '#2F5BD9' },
        { id: 'win95', nama: 'Windows 95', ket: 'Desktop teal, jendela abu-abu', bg: 'linear-gradient(#000080 0 14px,#C0C0C0 14px)', aksen: '#000080' },
        { id: 'xp', nama: 'Windows XP', ket: 'Luna: biru, krem, bukit hijau', bg: 'linear-gradient(#2F6FD6 0 14px,#A9D0F8 14px 60%,#4F9F2C 60%)', aksen: '#245EDC' },
        { id: 'linux', nama: 'Linux (Ubuntu)', ket: 'Aubergine & oranye, datar', bg: 'linear-gradient(90deg,#2C001E 0 30%,#E9E7E4 30%)', aksen: '#E95420' },
        { id: 'ios', nama: 'iOS Terang', ket: 'Tampilan klasik SiMAB', bg: 'linear-gradient(165deg,#E5E5EA,#EEEEF0)', aksen: '#0071E3' }
    ];
    var KUNCI = 'simab_tema', BAWAAN = 'teal';
    function baca() { try { return localStorage.getItem(KUNCI); } catch (e) { return null; } }
    function valid(t) { return DAFTAR.some(function (x) { return x.id === t; }); }
    function terapkan(t) {
        if (!valid(t)) t = BAWAAN;
        document.documentElement.setAttribute('data-tema', t);
        var p = document.querySelectorAll('.tema-kartu');
        for (var i = 0; i < p.length; i++) p[i].classList.toggle('is-terpilih', p[i].getAttribute('data-tema') === t);
        return t;
    }
    function simpan(t) { try { localStorage.setItem(KUNCI, t); } catch (e) { } }
    terapkan(baca());

    function bangun() {
        if (document.getElementById('tema-overlay')) return;
        var o = document.createElement('div'); o.id = 'tema-overlay';
        o.innerHTML = '<div id="tema-kotak" role="dialog" aria-label="Pilih tema tampilan"><h3>Tema tampilan</h3><p>Pilihan hanya berlaku di peramban ini.</p><div class="tema-pil">' +
            DAFTAR.map(function (x) {
                return '<button type="button" class="tema-kartu" data-tema="' + x.id + '"><div class="tema-sw" style="background:' + x.bg + '"><b style="background:' + x.aksen + '"></b><i></i></div><span>' + x.nama + '</span><small>' + x.ket + '</small></button>';
            }).join('') + '</div><button type="button" id="tema-tutup" class="btn-ios-secondary" style="margin-top:14px;width:100%">Selesai</button></div>';
        document.body.appendChild(o);
        o.addEventListener('click', function (e) {
            if (e.target === o || e.target.id === 'tema-tutup') { o.classList.remove('is-open'); return; }
            var k = e.target.closest ? e.target.closest('.tema-kartu') : null;
            if (k) { var t = k.getAttribute('data-tema'); simpan(t); terapkan(t); }
        });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape') o.classList.remove('is-open'); });
    }
    window.bukaTema = function () { bangun(); terapkan(baca()); document.getElementById('tema-overlay').classList.add('is-open'); };
    window.terapkanTema = function (t) { simpan(t); return terapkan(t); };
})();
