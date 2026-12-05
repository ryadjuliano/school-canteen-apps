-- =====================================================================
-- KantinKu: pengaturan aplikasi (gambar QRIS yang diunggah admin)
-- Jalankan SETELAH 20261205000000_payment_and_chat.sql
-- =====================================================================

create table public.app_settings (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

-- Semua user login boleh membaca (siswa perlu tahu lokasi gambar QRIS); hanya admin yang menulis.
create policy "settings_select" on public.app_settings for select to authenticated using (true);
create policy "settings_admin_insert" on public.app_settings for insert to authenticated
  with check ((select public.is_admin()));
create policy "settings_admin_update" on public.app_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "settings_admin_delete" on public.app_settings for delete to authenticated
  using ((select public.is_admin()));

-- Bucket publik untuk aset aplikasi (gambar QRIS). Hanya admin yang boleh mengunggah/menghapus.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('app-assets', 'app-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "app_assets_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'app-assets' and (select public.is_admin()));
create policy "app_assets_admin_update" on storage.objects for update to authenticated
  using (bucket_id = 'app-assets' and (select public.is_admin()));
create policy "app_assets_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'app-assets' and (select public.is_admin()));
