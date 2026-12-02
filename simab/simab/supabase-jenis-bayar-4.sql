-- Jenis bayar diperluas: UP, TUP, LS, KKP.
-- UP  : akhir SPM GUP / GUP Nihil
-- TUP : akhir SPM TUP Nihil
-- LS  : SPM LS
-- KKP : GUP KKP
alter table public.kegiatan drop constraint if exists kegiatan_jenis_bayar_cek;
alter table public.kegiatan add constraint kegiatan_jenis_bayar_cek
  check (jenis_bayar is null or jenis_bayar in ('UP', 'TUP', 'LS', 'KKP'));
