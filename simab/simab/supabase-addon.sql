-- Halaman Add-on: daftar ekstensi browser + berkas ZIP-nya.
-- Jalankan sekali di Supabase (SQL Editor). Aman dijalankan ulang.

create table if not exists public.addon (
  slug          text primary key,            -- mis. 'sakti', 'perjadin'
  nama          text not null,
  deskripsi     text,
  versi         text not null,               -- dibaca otomatis dari manifest.json di ZIP
  berkas        text not null,               -- path di bucket storage 'addon'
  ukuran        bigint,
  catatan       text,                        -- catatan rilis
  diunggah_oleh text,
  diunggah_pada timestamptz not null default now()
);

alter table public.addon enable row level security;

drop policy if exists addon_baca on public.addon;
create policy addon_baca on public.addon for select to authenticated using (true);

drop policy if exists addon_tulis on public.addon;
create policy addon_tulis on public.addon for all to authenticated
  using (public.fn_is_superadmin()) with check (public.fn_is_superadmin());

-- Bucket penyimpanan ZIP (privat: hanya pegawai yang login yang bisa mengunduh)
insert into storage.buckets (id, name, public) values ('addon', 'addon', false)
on conflict (id) do nothing;

drop policy if exists "addon baca" on storage.objects;
create policy "addon baca" on storage.objects for select to authenticated
  using (bucket_id = 'addon');

drop policy if exists "addon unggah" on storage.objects;
create policy "addon unggah" on storage.objects for insert to authenticated
  with check (bucket_id = 'addon' and public.fn_is_superadmin());

drop policy if exists "addon ubah" on storage.objects;
create policy "addon ubah" on storage.objects for update to authenticated
  using (bucket_id = 'addon' and public.fn_is_superadmin());

drop policy if exists "addon hapus" on storage.objects;
create policy "addon hapus" on storage.objects for delete to authenticated
  using (bucket_id = 'addon' and public.fn_is_superadmin());
