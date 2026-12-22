-- =====================================================================
-- KantinKu: batas waktu bayar 15 menit + notifikasi pesanan realtime
-- Jalankan SETELAH 20261205010000_app_settings_qris.sql
-- =====================================================================

alter table public.orders
  add column payment_due_at timestamptz not null default now() + interval '15 minutes';

-- Jaga batas waktu di semua jalur pembayaran (saldo maupun QRIS).
create or replace function public.guard_payment_deadline()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.payment_status = 'belum_dibayar' and new.payment_status <> 'belum_dibayar'
     and old.payment_due_at < now() then
    raise exception 'Batas waktu bayar pesanan #% sudah lewat. Silakan pesan ulang.', old.id;
  end if;
  -- Pembayaran ditolak admin → beri waktu 15 menit lagi.
  if old.payment_status <> 'belum_dibayar' and new.payment_status = 'belum_dibayar' then
    new.payment_due_at = now() + interval '15 minutes';
  end if;
  return new;
end;
$$;

create trigger orders_guard_payment_deadline
  before update of payment_status on public.orders
  for each row execute function public.guard_payment_deadline();

-- Batalkan pesanan yang lewat batas waktu dan kembalikan stoknya.
create or replace function public.expire_unpaid_orders()
returns void
language sql security definer set search_path = ''
as $$
  with expired as (
    update public.orders set status = 'dibatalkan'
    where status = 'menunggu' and payment_status = 'belum_dibayar' and payment_due_at < now()
    returning id
  ), restock as (
    select oi.menu_item_id, sum(oi.qty)::int as qty
    from public.order_items oi join expired e on e.id = oi.order_id
    group by oi.menu_item_id
  )
  update public.menu_items m set stock = m.stock + r.qty
  from restock r where m.id = r.menu_item_id;
$$;

revoke execute on function public.expire_unpaid_orders() from public, anon, authenticated;

-- Dijalankan tiap menit oleh database
create extension if not exists pg_cron;
select cron.schedule('expire-unpaid-orders', '* * * * *', 'select public.expire_unpaid_orders()');

-- Realtime untuk tabel pesanan (RLS tetap berlaku)
alter publication supabase_realtime add table public.orders;
