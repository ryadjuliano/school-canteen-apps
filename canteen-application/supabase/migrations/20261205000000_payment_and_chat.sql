-- =====================================================================
-- KantinKu: pembayaran pesanan (saldo / QRIS + konfirmasi admin) & chat siswa-admin
-- Jalankan SETELAH 20261110010000_canteen_core.sql
--
-- Alur baru:
--   1. Siswa membuat pesanan  → status pembayaran 'belum_dibayar' (saldo TIDAK dipotong)
--   2a. Bayar saldo            → saldo dipotong, langsung 'lunas'
--   2b. Bayar QRIS             → siswa menekan "Saya sudah bayar" → 'menunggu_konfirmasi'
--   3. Admin cek mutasi QRIS   → konfirmasi ('lunas') atau tolak (kembali 'belum_dibayar')
--   4. Penjual baru bisa memproses pesanan yang sudah 'lunas'
-- =====================================================================

-- ---------------------------------------------------------------------
-- Kolom pembayaran di orders
-- ---------------------------------------------------------------------
create type public.payment_status as enum ('belum_dibayar', 'menunggu_konfirmasi', 'lunas');
create type public.payment_method as enum ('saldo', 'qris');

alter table public.orders
  add column payment_status public.payment_status not null default 'belum_dibayar',
  add column payment_method public.payment_method,
  add column paid_at        timestamptz,
  add column confirmed_by   uuid references public.profiles (id) on delete set null;

-- Pesanan lama sudah dibayar dengan saldo saat dipesan (kecuali yang dibatalkan/dikembalikan).
update public.orders
set payment_status = 'lunas', payment_method = 'saldo', paid_at = created_at
where status <> 'dibatalkan';

create index orders_payment_idx on public.orders (payment_status) where payment_status = 'menunggu_konfirmasi';

-- ---------------------------------------------------------------------
-- Chat siswa ↔ admin. 1 siswa = 1 percakapan (student_id = pemilik percakapan)
-- ---------------------------------------------------------------------
create table public.messages (
  id         bigint generated always as identity primary key,
  student_id uuid not null references public.profiles (id) on delete cascade,
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  order_id   bigint references public.orders (id) on delete set null,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index messages_thread_idx on public.messages (student_id, created_at);

alter table public.messages enable row level security;

create policy "messages_select" on public.messages for select to authenticated
  using (student_id = (select auth.uid()) or (select public.is_admin()));

-- Kirim pesan hanya lewat RPC send_message
revoke insert, update, delete on public.messages from authenticated, anon;

-- Realtime: pesan baru langsung muncul di layar lawan bicara (RLS tetap berlaku)
alter publication supabase_realtime add table public.messages;

-- ---------------------------------------------------------------------
-- RPC: kirim pesan chat.
-- Siswa → ke admin (percakapannya sendiri). Admin → ke siswa p_student_id.
-- ---------------------------------------------------------------------
create or replace function public.send_message(
  p_student_id uuid, p_body text, p_order_id bigint default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_role    public.user_role := public.current_role_name();
  v_student uuid;
  v_body    text := trim(coalesce(p_body, ''));
  v_id      bigint;
begin
  if v_role = 'siswa' then
    v_student := v_uid;
  elsif v_role = 'admin' then
    v_student := p_student_id;
    if not exists (select 1 from public.profiles where id = v_student and role = 'siswa') then
      raise exception 'Siswa tidak ditemukan.';
    end if;
  else
    raise exception 'Chat hanya untuk siswa dan admin.';
  end if;

  if char_length(v_body) = 0 or char_length(v_body) > 1000 then
    raise exception 'Pesan harus 1–1000 karakter.';
  end if;
  if p_order_id is not null and not exists (
    select 1 from public.orders where id = p_order_id and student_id = v_student
  ) then
    raise exception 'Pesanan tidak ditemukan.';
  end if;

  insert into public.messages (student_id, sender_id, order_id, body)
  values (v_student, v_uid, p_order_id, v_body)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- place_order: sekarang TIDAK memotong saldo. Pembayaran dilakukan setelah pesanan dibuat.
-- (stok tetap langsung dikurangi supaya pesanan tidak rebutan)
-- ---------------------------------------------------------------------
create or replace function public.place_order(p_items jsonb, p_note text default null)
returns bigint[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_profile  public.profiles;
  v_total    integer := 0;
  v_order_id bigint;
  v_ids      bigint[] := '{}';
  r          record;
  s          record;
begin
  select * into v_profile from public.profiles where id = v_uid for update;
  if v_profile.id is null or v_profile.role <> 'siswa' then
    raise exception 'Hanya siswa yang bisa memesan.';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang masih kosong.';
  end if;

  drop table if exists pg_temp._cart;
  create temp table _cart on commit drop as
    select (x ->> 'menu_item_id')::bigint as menu_item_id, sum((x ->> 'qty')::int)::int as qty
    from jsonb_array_elements(p_items) x
    group by 1;

  if exists (select 1 from pg_temp._cart where qty is null or qty <= 0 or qty > 20) then
    raise exception 'Jumlah pesanan tidak valid.';
  end if;

  for r in
    select c.qty, m.*, st.is_open, st.name as stall_name
    from pg_temp._cart c
    join public.menu_items m on m.id = c.menu_item_id
    join public.stalls st on st.id = m.stall_id
    order by m.id
    for update of m
  loop
    if not r.is_open then
      raise exception 'Stan % sedang tutup.', r.stall_name;
    end if;
    if not r.is_available or r.stock < r.qty then
      raise exception 'Stok % tidak cukup (sisa %).', r.name, r.stock;
    end if;
    v_total := v_total + r.price * r.qty;
  end loop;

  if (select count(*) from pg_temp._cart) <> (
    select count(*) from pg_temp._cart c join public.menu_items m on m.id = c.menu_item_id
  ) then
    raise exception 'Ada menu yang sudah tidak tersedia.';
  end if;

  for s in
    select m.stall_id, sum(m.price * c.qty)::int as total
    from pg_temp._cart c join public.menu_items m on m.id = c.menu_item_id
    group by m.stall_id
  loop
    insert into public.orders (student_id, stall_id, student_name, class_name, total, note)
    values (v_uid, s.stall_id, v_profile.full_name, v_profile.class_name, s.total, nullif(trim(p_note), ''))
    returning id into v_order_id;

    insert into public.order_items (order_id, menu_item_id, name, emoji, price, qty)
    select v_order_id, m.id, m.name, m.emoji, m.price, c.qty
    from pg_temp._cart c join public.menu_items m on m.id = c.menu_item_id
    where m.stall_id = s.stall_id;

    v_ids := v_ids || v_order_id;
  end loop;

  update public.menu_items m set stock = m.stock - c.qty
  from pg_temp._cart c where m.id = c.menu_item_id;

  return v_ids;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: siswa membayar pesanan dengan saldo
-- ---------------------------------------------------------------------
create or replace function public.pay_order_with_balance(p_order_id bigint)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_order   public.orders;
  v_balance integer;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.student_id <> auth.uid() then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if v_order.status <> 'menunggu' then
    raise exception 'Pesanan ini sudah %, tidak bisa dibayar.', v_order.status;
  end if;
  if v_order.payment_status = 'lunas' then
    raise exception 'Pesanan ini sudah dibayar.';
  end if;
  if v_order.payment_status = 'menunggu_konfirmasi' then
    raise exception 'Pembayaran QRIS sedang menunggu konfirmasi admin.';
  end if;

  update public.profiles set balance = balance - v_order.total
  where id = v_order.student_id and balance >= v_order.total
  returning balance into v_balance;
  if v_balance is null then
    raise exception 'Saldo tidak cukup untuk membayar Rp%. Isi saldo atau bayar dengan QRIS.', v_order.total;
  end if;

  update public.orders
  set payment_status = 'lunas', payment_method = 'saldo', paid_at = now()
  where id = p_order_id;
  return v_balance;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: siswa menandai sudah membayar via QRIS → menunggu konfirmasi admin
-- Otomatis mengirim pesan ke admin di chat.
-- ---------------------------------------------------------------------
create or replace function public.submit_qris_payment(p_order_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.student_id <> auth.uid() then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if v_order.status <> 'menunggu' then
    raise exception 'Pesanan ini sudah %, tidak bisa dibayar.', v_order.status;
  end if;
  if v_order.payment_status <> 'belum_dibayar' then
    raise exception 'Pesanan ini sudah dibayar atau sedang menunggu konfirmasi.';
  end if;

  update public.orders
  set payment_status = 'menunggu_konfirmasi', payment_method = 'qris'
  where id = p_order_id;

  insert into public.messages (student_id, sender_id, order_id, body)
  values (
    v_order.student_id, v_order.student_id, p_order_id,
    format('Halo admin, saya sudah membayar pesanan #%s sebesar Rp%s lewat QRIS. Mohon dikonfirmasi ya 🙏',
           v_order.id, v_order.total)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- RPC: admin mengonfirmasi (p_approve = true) atau menolak pembayaran QRIS
-- Hasilnya dikirim ke siswa lewat chat.
-- ---------------------------------------------------------------------
create or replace function public.confirm_payment(p_order_id bigint, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if not public.is_admin() then
    raise exception 'Hanya admin yang bisa mengonfirmasi pembayaran.';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if v_order.payment_status <> 'menunggu_konfirmasi' then
    raise exception 'Pesanan ini tidak sedang menunggu konfirmasi pembayaran.';
  end if;

  if p_approve then
    update public.orders
    set payment_status = 'lunas', paid_at = now(), confirmed_by = auth.uid()
    where id = p_order_id;
    insert into public.messages (student_id, sender_id, order_id, body)
    values (v_order.student_id, auth.uid(), p_order_id,
            format('Pembayaran pesanan #%s sudah kami terima ✅ Pesananmu segera disiapkan.', v_order.id));
  else
    update public.orders
    set payment_status = 'belum_dibayar', payment_method = null
    where id = p_order_id;
    insert into public.messages (student_id, sender_id, order_id, body)
    values (v_order.student_id, auth.uid(), p_order_id,
            format('Pembayaran pesanan #%s belum kami temukan ❌ Silakan bayar ulang atau balas chat ini.', v_order.id));
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- advance_order_status: hanya pesanan yang sudah lunas yang boleh diproses
-- ---------------------------------------------------------------------
create or replace function public.advance_order_status(p_order_id bigint)
returns public.order_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders;
  v_next  public.order_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if not (public.is_admin() or public.owns_stall(v_order.stall_id)) then
    raise exception 'Kamu tidak berhak mengubah pesanan ini.';
  end if;
  if v_order.payment_status <> 'lunas' then
    raise exception 'Pesanan #% belum dibayar.', v_order.id;
  end if;

  v_next := case v_order.status
    when 'menunggu'     then 'disiapkan'
    when 'disiapkan'    then 'siap_diambil'
    when 'siap_diambil' then 'selesai'
  end;
  if v_next is null then
    raise exception 'Pesanan sudah %.', v_order.status;
  end if;

  update public.orders set status = v_next where id = p_order_id;
  return v_next;
end;
$$;

-- ---------------------------------------------------------------------
-- cancel_order: saldo dikembalikan hanya jika pesanan sudah lunas
-- (pembayaran QRIS yang dibatalkan dikembalikan ke saldo jajan)
-- ---------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if not (v_order.student_id = auth.uid() or public.is_admin() or public.owns_stall(v_order.stall_id)) then
    raise exception 'Kamu tidak berhak membatalkan pesanan ini.';
  end if;
  if v_order.status <> 'menunggu' then
    raise exception 'Pesanan yang sudah diproses tidak bisa dibatalkan.';
  end if;
  if v_order.payment_status = 'menunggu_konfirmasi' then
    raise exception 'Pembayaran sedang menunggu konfirmasi admin. Konfirmasi atau tolak dulu sebelum membatalkan.';
  end if;

  update public.orders set status = 'dibatalkan' where id = p_order_id;
  if v_order.payment_status = 'lunas' then
    update public.profiles set balance = balance + v_order.total where id = v_order.student_id;
  end if;
  update public.menu_items m set stock = m.stock + oi.qty
  from public.order_items oi
  where oi.order_id = p_order_id and m.id = oi.menu_item_id;
end;
$$;

revoke execute on function
  public.send_message(uuid, text, bigint),
  public.pay_order_with_balance(bigint),
  public.submit_qris_payment(bigint),
  public.confirm_payment(bigint, boolean)
from public, anon;
grant execute on function
  public.send_message(uuid, text, bigint),
  public.pay_order_with_balance(bigint),
  public.submit_qris_payment(bigint),
  public.confirm_payment(bigint, boolean)
to authenticated;
