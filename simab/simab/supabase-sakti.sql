-- =====================================================================
-- Status "sudah tercatat di SAKTI" pada kegiatan
-- Jalankan SEKALI di Supabase > SQL Editor. Aman dijalankan ulang.
-- Nomor SPBy dari SAKTI ditulis di awal uraian, mis. "(SPBy-1052) Belanja ...".
-- =====================================================================
alter table public.kegiatan add column if not exists sakti_status text;       -- null | 'sudah'
alter table public.kegiatan add column if not exists sakti_pada   timestamptz;
