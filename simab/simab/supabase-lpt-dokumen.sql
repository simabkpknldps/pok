-- Dokumen LPT (PDF di Google Drive) untuk kegiatan perjadin.
-- Jalankan SEKALI di Supabase > SQL Editor. Aman diulang.
alter table public.kegiatan add column if not exists lpt_link text;
