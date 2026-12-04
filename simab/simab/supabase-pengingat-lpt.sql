-- =====================================================================
-- Pengingat LPT lewat WhatsApp
-- Pelaksana perjalanan dinas (MAK 524111/524113) yang tgl_selesai-nya sudah lewat
-- lebih dari N hari (bawaan 3), berstatus Terlaksana, dan tgl_lpt masih kosong diingatkan lewat WA.
-- Pesan masuk ke antrean wa_outbox yang sudah dikirim bot Ayyubi (wa-outbox-worker.js).
-- Jalankan SEKALI di Supabase > SQL Editor. Aman dijalankan ulang.
-- Prasyarat: supabase-keamanan-akun.sql sudah dijalankan (tabel pegawai_kontak, wa_outbox).
-- =====================================================================

-- Kolom tambahan: nomor yang diisi admin (belum diverifikasi pemiliknya)
alter table public.pegawai_kontak add column if not exists sumber text not null default 'verifikasi';  -- verifikasi | admin

-- Pengaturan per kantor
create table if not exists public.pengingat_lpt_pengaturan (
  kantor_id   text primary key,
  otomatis    boolean not null default false,
  batas_hari  int not null default 3,      -- diingatkan bila selesai lebih dari ... hari lalu
  ulang_hari  int not null default 3,      -- jarak minimal antar pengingat ke orang yang sama
  diubah_oleh text,
  diubah_pada timestamptz default now()
);
alter table public.pengingat_lpt_pengaturan enable row level security;
drop policy if exists "pl_pengaturan_baca" on public.pengingat_lpt_pengaturan;
create policy "pl_pengaturan_baca" on public.pengingat_lpt_pengaturan for select to authenticated
  using (public.fn_is_superadmin() or (public.fn_is_admin() and kantor_id = public.fn_pegawai_kantor_id()));

-- Riwayat pengiriman
create table if not exists public.pengingat_lpt_log (
  id bigint generated always as identity primary key,
  kantor_id text not null,
  nip text not null,
  jumlah_kegiatan int not null default 0,
  sumber text not null default 'manual',   -- manual | otomatis
  dikirim_oleh text,
  dibuat_pada timestamptz not null default now()
);
create index if not exists pengingat_lpt_log_idx on public.pengingat_lpt_log (kantor_id, nip, dibuat_pada desc);
alter table public.pengingat_lpt_log enable row level security;
drop policy if exists "pl_log_baca" on public.pengingat_lpt_log;
create policy "pl_log_baca" on public.pengingat_lpt_log for select to authenticated
  using (public.fn_is_superadmin() or (public.fn_is_admin() and kantor_id = public.fn_pegawai_kantor_id()));

-- Boleh mengelola kantor ini? (admin kantor itu atau superadmin)
create or replace function public.fn_pl_boleh(p_kantor text)
returns boolean language sql stable security definer set search_path = public as
$$ select public.fn_is_superadmin() or (public.fn_is_admin() and p_kantor = public.fn_pegawai_kantor_id()) $$;
grant execute on function public.fn_pl_boleh(text) to authenticated;

-- Normalisasi nomor: 0812... / +62812... / 62812... -> 62812...
create or replace function public.fn_pl_nomor(p text)
returns text language sql immutable as
$$ select case
     when d ~ '^0\d{8,13}$' then '62' || substr(d, 2)
     when d ~ '^62\d{8,13}$' then d
     when d ~ '^8\d{8,13}$' then '62' || d
     else null end
   from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x $$;

-- Daftar pelaksana yang LPT-nya terlambat, dikelompokkan per pegawai (dengan pemeriksaan hak)
create or replace function public.fn_pengingat_lpt_daftar(p_kantor text, p_tahun int, p_batas int default 3)
returns table (nip text, nama text, no_wa text, terverifikasi boolean, jumlah int, terlama_hari int, kegiatan jsonb, terakhir_diingatkan timestamptz)
language plpgsql stable security definer set search_path = public as
$$
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  return query select * from public.fn_pengingat_lpt_daftar_inti(p_kantor, p_tahun, p_batas);
end $$;
grant execute on function public.fn_pengingat_lpt_daftar(text, int, int) to authenticated;

-- Inti: antrekan pesan WA untuk pegawai terlambat LPT (dipakai tombol manual dan jadwal otomatis)
create or replace function public.fn_pl_antre(p_kantor text, p_tahun int, p_nips text[], p_sumber text, p_oleh text, p_hormati_jeda boolean)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  cfg public.pengingat_lpt_pengaturan;
  r record; n_ok int := 0; n_tanpa int := 0; n_jeda int := 0; pesan text; baris text; it jsonb; i int; no text;
begin
  select * into cfg from public.pengingat_lpt_pengaturan where kantor_id = p_kantor;
  if not found then cfg.batas_hari := 3; cfg.ulang_hari := 3; end if;
  for r in select * from public.fn_pengingat_lpt_daftar_inti(p_kantor, p_tahun, cfg.batas_hari) loop
    if p_nips is not null and not (r.nip = any (p_nips)) then continue; end if;
    no := public.fn_pl_nomor(r.no_wa);
    if no is null then n_tanpa := n_tanpa + 1; continue; end if;
    if p_hormati_jeda and r.terakhir_diingatkan is not null and r.terakhir_diingatkan > now() - make_interval(days => cfg.ulang_hari) then n_jeda := n_jeda + 1; continue; end if;
    baris := ''; i := 0;
    for it in select * from jsonb_array_elements(r.kegiatan) loop
      i := i + 1;
      exit when i > 6;
      baris := baris || i || '. ' || case when coalesce(it->>'st', '') <> '' then (it->>'st') || ' - ' else '' end || coalesce(it->>'tujuan', '-') || ' (selesai ' || to_char((it->>'selesai')::date, 'DD-MM-YYYY') || ', ' || (it->>'hari') || ' hari lalu)' || E'\n';
    end loop;
    if r.jumlah > 6 then baris := baris || '...dan ' || (r.jumlah - 6) || ' lainnya' || E'\n'; end if;
    pesan := 'Yth. ' || r.nama || E',\n\nSiMAB mengingatkan: ' || r.jumlah || ' perjalanan dinas Anda sudah selesai lebih dari ' || cfg.batas_hari || E' hari, tetapi LPT-nya belum tercatat.\n\n' || baris
          || E'\nMohon segera dilengkapi di e-Perjadin masing-masing, dan ingatkan rekan setim Anda untuk mengirim di e-Perjadin.\n\n_Pesan otomatis dari SiMAB (akan berhenti sendiri setelah LPT tercatat)._';
    insert into public.wa_outbox (no_wa, pesan) values (no, pesan);
    insert into public.pengingat_lpt_log (kantor_id, nip, jumlah_kegiatan, sumber, dikirim_oleh) values (p_kantor, r.nip, r.jumlah, p_sumber, p_oleh);
    n_ok := n_ok + 1;
  end loop;
  return jsonb_build_object('diantrekan', n_ok, 'tanpa_nomor', n_tanpa, 'dilewati_jeda', n_jeda);
end $$;
revoke all on function public.fn_pl_antre(text, int, text[], text, text, boolean) from public, anon, authenticated;

-- Versi tanpa pemeriksaan hak (dipanggil hanya dari fn_pl_antre; jalankan sebagai pemilik)
create or replace function public.fn_pengingat_lpt_daftar_inti(p_kantor text, p_tahun int, p_batas int)
returns table (nip text, nama text, no_wa text, terverifikasi boolean, jumlah int, terlama_hari int, kegiatan jsonb, terakhir_diingatkan timestamptz)
language plpgsql stable security definer set search_path = public as
$$
begin
  return query
  with k as (
    select g.id, g.pelaksana, g.tujuan, g.uraian,
           (case when g.tgl_selesai::text ~ '^\d{4}-\d{2}-\d{2}' then substr(g.tgl_selesai::text, 1, 10)::date end) as selesai
    from public.kegiatan g
    where g.kantor_id = p_kantor and g.tahun = p_tahun
      and (g.mak like '%524111%' or g.mak like '%524113%')
      and g.status = 'Terlaksana'          -- hanya yang berstatus Terlaksana; LPT/Terbayar/Selesai diabaikan walau tgl_lpt kosong
      and coalesce(nullif(trim(g.tgl_lpt::text), ''), '') = ''
      and coalesce(g.pelaksana, '') <> ''
  ), lewat as (
    select k.*, (current_date - k.selesai) as hari from k where k.selesai is not null and (current_date - k.selesai) > p_batas
  ), pg as (
    select lower(trim(p.nama)) as kn, min(p.id::text) as nip, min(p.nama) as nama
    from public.pegawai p where p.kantor_id = p_kantor group by lower(trim(p.nama)) having count(*) = 1
  )
  select pg.nip, pg.nama, kt.no_wa, (kt.terverifikasi_pada is not null),
         count(*)::int, max(l.hari)::int,
         jsonb_agg(jsonb_build_object('id', l.id, 'st', coalesce(substring(l.uraian from 'ST-[^[:space:]]+'), ''), 'tujuan', coalesce(nullif(l.tujuan, ''), left(l.uraian, 70)), 'selesai', l.selesai, 'hari', l.hari) order by l.selesai),
         (select max(x.dibuat_pada) from public.pengingat_lpt_log x where x.kantor_id = p_kantor and x.nip = pg.nip)
  from lewat l
  join pg on pg.kn = lower(trim(l.pelaksana))
  left join public.pegawai_kontak kt on kt.nip = pg.nip
  group by pg.nip, pg.nama, kt.no_wa, kt.terverifikasi_pada
  order by max(l.hari) desc;
end $$;
revoke all on function public.fn_pengingat_lpt_daftar_inti(text, int, int) from public, anon, authenticated;

-- Tombol "Kirim sekarang" (admin / superadmin). p_nips null = semua yang terlambat dan punya nomor.
create or replace function public.pengingat_lpt_kirim(p_kantor text, p_tahun int, p_nips text[] default null)
returns jsonb language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  return public.fn_pl_antre(p_kantor, p_tahun, p_nips, 'manual', split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), false);
end $$;
grant execute on function public.pengingat_lpt_kirim(text, int, text[]) to authenticated;

-- Pengaturan: baca/ubah (otomatis, batas hari, jarak ulang)
create or replace function public.pengingat_lpt_atur(p_kantor text, p_otomatis boolean, p_batas int, p_ulang int)
returns void language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  insert into public.pengingat_lpt_pengaturan (kantor_id, otomatis, batas_hari, ulang_hari, diubah_oleh, diubah_pada)
  values (p_kantor, p_otomatis, greatest(1, least(p_batas, 60)), greatest(1, least(p_ulang, 30)), split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), now())
  on conflict (kantor_id) do update set otomatis = excluded.otomatis, batas_hari = excluded.batas_hari, ulang_hari = excluded.ulang_hari, diubah_oleh = excluded.diubah_oleh, diubah_pada = now();
end $$;
grant execute on function public.pengingat_lpt_atur(text, boolean, int, int) to authenticated;

-- Admin mengisi nomor WA pegawai (belum diverifikasi pemilik; tidak dipakai untuk reset password)
create or replace function public.pengingat_lpt_isi_nomor(p_kantor text, p_nip text, p_no_wa text)
returns text language plpgsql security definer set search_path = public as
$$
declare no text := public.fn_pl_nomor(p_no_wa);
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  if no is null then raise exception 'Format nomor tidak dikenali (contoh 081234567890)'; end if;
  if not exists (select 1 from public.pegawai where id::text = p_nip and kantor_id = p_kantor) then raise exception 'Pegawai tidak ditemukan di kantor ini'; end if;
  -- nomor yang sudah diverifikasi pemiliknya tidak ditimpa
  if exists (select 1 from public.pegawai_kontak where nip = p_nip and terverifikasi_pada is not null) then raise exception 'Nomor pegawai ini sudah diverifikasi oleh pemiliknya'; end if;
  insert into public.pegawai_kontak (nip, no_wa, terverifikasi_pada, diubah_pada, sumber) values (p_nip, no, null, now(), 'admin')
  on conflict (nip) do update set no_wa = excluded.no_wa, diubah_pada = now(), sumber = 'admin';
  return no;
end $$;
grant execute on function public.pengingat_lpt_isi_nomor(text, text, text) to authenticated;

-- Cakupan nomor WA per kantor: siapa yang belum punya nomor
create or replace function public.pengingat_lpt_cakupan(p_kantor text)
returns table (nip text, nama text, no_wa text, terverifikasi boolean, sumber text)
language plpgsql stable security definer set search_path = public as
$$
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  return query
  select p.id::text, p.nama::text, kt.no_wa, (kt.terverifikasi_pada is not null), kt.sumber
  from public.pegawai p left join public.pegawai_kontak kt on kt.nip = p.id::text
  where p.kantor_id = p_kantor order by p.nama;
end $$;
grant execute on function public.pengingat_lpt_cakupan(text) to authenticated;

-- Pengiriman otomatis harian (08.00 WITA = 00.00 UTC, Senin-Jumat) untuk kantor yang menyalakannya
create or replace function public.pengingat_lpt_otomatis()
returns void language plpgsql security definer set search_path = public as
$$
declare c record;
begin
  for c in select kantor_id from public.pengingat_lpt_pengaturan where otomatis loop
    perform public.fn_pl_antre(c.kantor_id, extract(year from current_date)::int, null, 'otomatis', 'jadwal', true);
  end loop;
end $$;
revoke all on function public.pengingat_lpt_otomatis() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule('pengingat-lpt') from cron.job where jobname = 'pengingat-lpt';
  perform cron.schedule('pengingat-lpt', '0 0 * * 1-5', 'select public.pengingat_lpt_otomatis()');
exception when others then
  raise notice 'pg_cron belum aktif: aktifkan di Database > Extensions (pg_cron), lalu jalankan ulang berkas ini. Pengiriman manual tetap bisa dipakai. (%)', sqlerrm;
end $$;
