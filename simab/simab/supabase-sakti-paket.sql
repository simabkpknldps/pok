-- Satu SPBy memuat beberapa detail POK (mis. honorarium): tiap detail tetap satu baris kegiatan,
-- diikat oleh kolom sakti_paket (isinya id baris pertama). Baris biasa: kosong.
alter table public.kegiatan add column if not exists sakti_paket text;
create index if not exists kegiatan_sakti_paket_idx on public.kegiatan (sakti_paket) where sakti_paket is not null;
