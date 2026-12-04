-- =====================================================================
-- SiMAB: hal yang dipakai halaman LOGIN (sebelum masuk)
--  1) Info Perbendaharaan boleh DIBACA tanpa login (hanya baca; menulis tetap admin)
--  2) Catatan pemakaian "Coba Jarwo" (tamu) untuk pembatasan per IP
-- Aman dijalankan berulang.
-- =====================================================================

grant select on public.info_perbendaharaan to anon;
drop policy if exists "info_select_anon" on public.info_perbendaharaan;
create policy "info_select_anon" on public.info_perbendaharaan for select to anon using (true);

create table if not exists public.jarwo_tamu_log (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  dibuat_pada timestamptz not null default now()
);
create index if not exists jarwo_tamu_log_ip_idx on public.jarwo_tamu_log (ip_hash, dibuat_pada desc);
alter table public.jarwo_tamu_log enable row level security;   -- tanpa policy: hanya Edge Function (service role) yang bisa mengakses
