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
    pesan := 'Yth. ' || r.nama || E',\n\nJarwo mengingatkan: ' || r.jumlah || ' perjalanan dinas Anda sudah selesai lebih dari ' || cfg.batas_hari || E' hari, tetapi LPT-nya belum tercatat.\n\n' || baris
          || E'\nMohon segera dilengkapi di e-Perjadin masing-masing, dan ingatkan rekan setim Anda untuk mengirim di e-Perjadin.\n\n_🤖 Pesan otomatis dari Jarwo (Bot SiMAB) (akan berhenti sendiri setelah LPT tercatat)._';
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

-- =====================================================================
-- Popup pengingat per nomor ST (dari Daftar Kegiatan dan halaman Pengingat LPT)
-- =====================================================================
alter table public.pengingat_lpt_log add column if not exists st text;
alter table public.pengingat_lpt_log add column if not exists jenis text;

-- Semua pelaksana pada nomor ST tertentu (apa pun statusnya), lengkap dengan status WA dan LPT
create or replace function public.pengingat_lpt_st(p_kantor text, p_tahun int, p_st text[])
returns table (st text, kegiatan_id text, tujuan text, mulai text, selesai text, status text, tgl_lpt text,
               pelaksana text, nip text, nama text, no_wa text, terverifikasi boolean, hari int, terakhir timestamptz)
language plpgsql stable security definer set search_path = public as
$$
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  return query
  with pg as (
    select lower(trim(p.nama)) as kn, min(p.id::text) as nip, min(p.nama) as nama
    from public.pegawai p where p.kantor_id = p_kantor group by lower(trim(p.nama)) having count(*) = 1
  ), k as (
    select g.id::text as id, substring(g.uraian from 'ST-[^[:space:]]+') as st, g.tujuan, g.pelaksana, g.status,
           g.tgl_mulai::text as mulai, g.tgl_selesai::text as selesai, g.tgl_lpt::text as tgl_lpt
    from public.kegiatan g
    where g.kantor_id = p_kantor and g.tahun = p_tahun and substring(g.uraian from 'ST-[^[:space:]]+') = any (p_st)
  )
  select k.st, k.id, k.tujuan::text, k.mulai, k.selesai, k.status::text, k.tgl_lpt, k.pelaksana::text,
         pg.nip, pg.nama::text, kt.no_wa::text, (kt.terverifikasi_pada is not null),
         (case when k.selesai ~ '^\d{4}-\d{2}-\d{2}' then (current_date - substr(k.selesai, 1, 10)::date) end)::int,
         (select max(x.dibuat_pada) from public.pengingat_lpt_log x where x.kantor_id = p_kantor and x.nip = pg.nip)
  from k left join pg on pg.kn = lower(trim(k.pelaksana)) left join public.pegawai_kontak kt on kt.nip = pg.nip
  order by k.st, k.pelaksana;
end $$;
grant execute on function public.pengingat_lpt_st(text, int, text[]) to authenticated;

-- Kirim pengingat sesuai pilihan di popup.
-- p_item: [{"nip":"...","st":["ST-1/KNL.1401/2026", ...]}]; p_pesan memakai {nama} dan {daftar}.
create or replace function public.pengingat_lpt_kirim_pilihan(p_kantor text, p_tahun int, p_item jsonb, p_pesan text, p_jenis text default 'lpt')
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  it jsonb; v_nip text; v_st text[]; v_nama text; v_no text; v_daftar text; v_pesan text; r record;
  n_ok int := 0; n_gagal int := 0; masalah text[] := '{}';
begin
  if not public.fn_pl_boleh(p_kantor) then raise exception 'Tidak berhak'; end if;
  if coalesce(length(trim(p_pesan)), 0) < 5 or length(p_pesan) > 1500 then raise exception 'Isi pesan kosong atau terlalu panjang (maks 1500 karakter)'; end if;
  if jsonb_array_length(coalesce(p_item, '[]'::jsonb)) = 0 or jsonb_array_length(p_item) > 100 then raise exception 'Pilih 1 sampai 100 penerima'; end if;
  for it in select * from jsonb_array_elements(p_item) loop
    v_nip := it ->> 'nip';
    select coalesce(array_agg(x), '{}') into v_st from jsonb_array_elements_text(it -> 'st') x;
    select p.nama::text into v_nama from public.pegawai p where p.id::text = v_nip and p.kantor_id = p_kantor;
    if v_nama is null then n_gagal := n_gagal + 1; masalah := masalah || ('NIP ' || coalesce(v_nip, '?') || ' tidak ditemukan'); continue; end if;
    select public.fn_pl_nomor(kt.no_wa) into v_no from public.pegawai_kontak kt where kt.nip = v_nip;
    if v_no is null then n_gagal := n_gagal + 1; masalah := masalah || (v_nama || ': belum ada nomor WA'); continue; end if;
    v_daftar := '';
    for r in
      select substring(g.uraian from 'ST-[^[:space:]]+') as st, max(g.tujuan) as tujuan, min(g.tgl_mulai::text) as mulai, max(g.tgl_selesai::text) as selesai
      from public.kegiatan g
      where g.kantor_id = p_kantor and g.tahun = p_tahun and lower(trim(g.pelaksana)) = lower(trim(v_nama))
        and substring(g.uraian from 'ST-[^[:space:]]+') = any (v_st)
      group by 1 order by 1
    loop
      v_daftar := v_daftar || '- ' || r.st || ' - ' || coalesce(nullif(r.tujuan, ''), '-')
        || case when r.selesai ~ '^\d{4}-\d{2}-\d{2}' then ' (selesai ' || to_char(substr(r.selesai, 1, 10)::date, 'DD-MM-YYYY') || ')' else '' end || E'\n';
    end loop;
    if v_daftar = '' then n_gagal := n_gagal + 1; masalah := masalah || (v_nama || ': ST tidak ditemukan'); continue; end if;
    v_pesan := replace(replace(p_pesan, '{nama}', v_nama), '{daftar}', v_daftar);
    if v_pesan !~* 'bot simab' then v_pesan := rtrim(v_pesan) || E'\n\n_🤖 Pesan otomatis dari Jarwo (Bot SiMAB)._'; end if;
    insert into public.wa_outbox (no_wa, pesan) values (v_no, v_pesan);
    insert into public.pengingat_lpt_log (kantor_id, nip, jumlah_kegiatan, sumber, dikirim_oleh, st, jenis)
      values (p_kantor, v_nip, cardinality(v_st), 'popup', split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), array_to_string(v_st, ', '), left(coalesce(p_jenis, ''), 20));
    n_ok := n_ok + 1;
  end loop;
  return jsonb_build_object('diantrekan', n_ok, 'gagal', n_gagal, 'masalah', to_jsonb(masalah));
end $$;
grant execute on function public.pengingat_lpt_kirim_pilihan(text, int, jsonb, text, text) to authenticated;

-- =====================================================================
-- Pemantau balasan: pesan WA masuk ke nomor bot dari pegawai yang punya nomor terdaftar.
-- Hanya dicatat oleh bot (service key); hanya SUPERADMIN yang bisa membaca. Simpan 90 hari.
-- =====================================================================
create table if not exists public.wa_inbox (
  id bigserial primary key,
  no_wa text not null,
  pesan text not null,
  waktu timestamptz not null default now()
);
create index if not exists wa_inbox_waktu_idx on public.wa_inbox (waktu desc);
alter table public.wa_inbox enable row level security;   -- tanpa policy: hanya service key & fungsi di bawah

create or replace function public.pengingat_lpt_balasan(p_limit int default 100)
returns table (id bigint, waktu timestamptz, no_wa text, nip text, nama text, pesan text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  delete from public.wa_inbox d where d.waktu < now() - interval '90 days';
  return query
    select i.id, i.waktu, i.no_wa, kt.nip, pg.nama::text, i.pesan
    from public.wa_inbox i
    left join public.pegawai_kontak kt on public.fn_pl_nomor(kt.no_wa) = public.fn_pl_nomor(i.no_wa)
    left join public.pegawai pg on pg.id::text = kt.nip
    order by i.waktu desc limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;
grant execute on function public.pengingat_lpt_balasan(int) to authenticated;

-- =====================================================================
-- Percakapan WA ala "mini WhatsApp" (superadmin): daftar nomor, riwayat pesan, balas dari SiMAB,
-- bot diam 1 jam setelah superadmin membalas, "bot on" untuk mengaktifkan lagi.
-- =====================================================================
alter table public.wa_inbox add column if not exists arah text not null default 'masuk';  -- masuk | bot | superadmin | sistem
create table if not exists public.wa_bot_diam (
  no_wa text primary key,
  sampai timestamptz not null
);
alter table public.wa_bot_diam enable row level security;   -- tanpa policy: bot (service key) & fungsi di bawah

create or replace function public.wa_percakapan_daftar()
returns table (no_wa text, nip text, nama text, terakhir timestamptz, pesan_terakhir text, arah_terakhir text, jumlah bigint, diam_sampai timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  delete from public.wa_inbox d where d.waktu < now() - interval '90 days';
  return query
  with m as (select public.fn_pl_nomor(i.no_wa) as n, i.id, i.waktu, i.pesan, i.arah from public.wa_inbox i),
  t as (select distinct on (m.n) m.n, m.waktu, m.pesan, m.arah from m where m.n is not null order by m.n, m.waktu desc, m.id desc),
  c as (select m.n, count(*) as j from m group by m.n)
  select t.n, k.nip, k.nama, t.waktu, t.pesan, t.arah, c.j,
         (select b.sampai from public.wa_bot_diam b where public.fn_pl_nomor(b.no_wa) = t.n and b.sampai > now())
  from t join c on c.n = t.n
  left join lateral (select kt.nip, pg.nama::text as nama from public.pegawai_kontak kt
                     left join public.pegawai pg on pg.id::text = kt.nip
                     where public.fn_pl_nomor(kt.no_wa) = t.n limit 1) k on true
  order by t.waktu desc;
end $$;
grant execute on function public.wa_percakapan_daftar() to authenticated;

create or replace function public.wa_percakapan_pesan(p_no text, p_limit int default 200)
returns table (id bigint, waktu timestamptz, arah text, pesan text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  return query
  select x.id, x.waktu, x.arah, x.pesan from (
    select i.id, i.waktu, i.arah, i.pesan from public.wa_inbox i
    where public.fn_pl_nomor(i.no_wa) = public.fn_pl_nomor(p_no)
    order by i.waktu desc, i.id desc limit greatest(1, least(coalesce(p_limit, 200), 500))
  ) x order by x.waktu asc, x.id asc;
end $$;
grant execute on function public.wa_percakapan_pesan(text, int) to authenticated;

-- Superadmin membalas: pesan masuk antrean (diberi tag Superadmin), bot diam 1 jam untuk nomor itu.
create or replace function public.wa_superadmin_balas(p_no text, p_pesan text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_no text := public.fn_pl_nomor(p_no); v_sampai timestamptz := now() + interval '1 hour';
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  if v_no is null then raise exception 'Nomor tidak valid'; end if;
  if coalesce(length(trim(p_pesan)), 0) < 1 or length(p_pesan) > 1500 then raise exception 'Pesan kosong atau terlalu panjang (maks 1500 karakter)'; end if;
  if not exists (select 1 from public.pegawai_kontak kt where public.fn_pl_nomor(kt.no_wa) = v_no)
     and not exists (select 1 from public.wa_inbox i where public.fn_pl_nomor(i.no_wa) = v_no) then
    raise exception 'Nomor tidak dikenal';
  end if;
  insert into public.wa_outbox (no_wa, pesan) values (v_no, E'*Superadmin SiMAB*\n' || trim(p_pesan));
  insert into public.wa_inbox (no_wa, pesan, arah) values (v_no, trim(p_pesan), 'superadmin');
  insert into public.wa_bot_diam (no_wa, sampai) values (v_no, v_sampai)
    on conflict (no_wa) do update set sampai = excluded.sampai;
  return v_sampai;
end $$;
grant execute on function public.wa_superadmin_balas(text, text) to authenticated;

-- Aktif/nonaktifkan balasan otomatis bot untuk satu nomor ("bot on" = aktif).
create or replace function public.wa_bot_atur(p_no text, p_aktif boolean)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_no text := public.fn_pl_nomor(p_no); v_sampai timestamptz := now() + interval '1 hour';
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  if v_no is null then raise exception 'Nomor tidak valid'; end if;
  if p_aktif then
    delete from public.wa_bot_diam where public.fn_pl_nomor(no_wa) = v_no;
    insert into public.wa_inbox (no_wa, pesan, arah) values (v_no, 'Bot SiMAB diaktifkan kembali oleh superadmin', 'sistem');
    return null;
  end if;
  insert into public.wa_bot_diam (no_wa, sampai) values (v_no, v_sampai) on conflict (no_wa) do update set sampai = excluded.sampai;
  insert into public.wa_inbox (no_wa, pesan, arah) values (v_no, 'Bot SiMAB didiamkan 1 jam oleh superadmin', 'sistem');
  return v_sampai;
end $$;
grant execute on function public.wa_bot_atur(text, boolean) to authenticated;

-- Pesan masuk 14 hari terakhir (untuk angka notifikasi "belum dibaca" di tombol WhatsApp superadmin)
create or replace function public.wa_masuk_ringkas()
returns table (no_wa text, waktu timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_is_superadmin() then raise exception 'Hanya superadmin'; end if;
  return query
    select public.fn_pl_nomor(i.no_wa), i.waktu from public.wa_inbox i
    where i.arah = 'masuk' and i.waktu > now() - interval '14 days'
    order by i.waktu desc limit 1000;
end $$;
grant execute on function public.wa_masuk_ringkas() to authenticated;
