-- =====================================================================
-- SiMAB: hal yang dipakai halaman LOGIN (sebelum masuk)
--  1) Info Perbendaharaan boleh DIBACA tanpa login (hanya baca; menulis tetap admin)
--  2) Catatan batas pemakaian "Coba Jarwo" (tamu) per IP
-- Aman dijalankan berulang.
-- =====================================================================

grant select on public.info_perbendaharaan to anon;
drop policy if exists "info_select_anon" on public.info_perbendaharaan;
create policy "info_select_anon" on public.info_perbendaharaan for select to anon using (true);

-- Batas "Coba Jarwo" (tamu): 10 pertanyaan per 5 jam per IP; jendela mulai dari pertanyaan pertama, lalu reset penuh.
create table if not exists public.jarwo_tamu_batas (
  ip_hash text primary key,
  mulai timestamptz not null default now(),
  jumlah int not null default 0
);
alter table public.jarwo_tamu_batas enable row level security;   -- tanpa policy: hanya Edge Function (service role) yang bisa mengakses
drop table if exists public.jarwo_tamu_log;                       -- tabel versi lama, sudah tidak dipakai
