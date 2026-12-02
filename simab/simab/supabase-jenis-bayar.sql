-- Jenis bayar (UP / TUP) pada tabel kegiatan.
-- Jalankan sekali di Supabase (SQL Editor). Aman dijalankan ulang.
-- Baris lama dibiarkan NULL = "Belum ditandai" (tidak ditebak otomatis).

alter table public.kegiatan add column if not exists jenis_bayar text;

alter table public.kegiatan drop constraint if exists kegiatan_jenis_bayar_cek;
alter table public.kegiatan add constraint kegiatan_jenis_bayar_cek
  check (jenis_bayar is null or jenis_bayar in ('UP', 'TUP'));

create index if not exists kegiatan_jenis_bayar_idx on public.kegiatan (kantor_id, tahun, jenis_bayar);

-- Cek hasil: berapa baris per jenis
-- select jenis_bayar, count(*) from public.kegiatan group by 1 order by 1;
