"use server";

import { refresh } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionState, UserRole } from "@/lib/types";

// Setiap action memeriksa peran di sini, dan database memeriksanya lagi (RLS/RPC).

type DbError = { code?: string; message: string } | null;

function result(error: DbError, success: string): ActionState {
  if (!error) {
    refresh();
    return { success };
  }
  // P0001 = pesan dari `raise exception` di fungsi SQL (sudah ramah pengguna)
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "42501") return { error: "Kamu tidak punya akses untuk aksi ini." };
  if (error.code === "23505") return { error: "Data yang sama sudah ada." };
  if (error.code === "23503") return { error: "Data masih dipakai di pesanan, tidak bisa dihapus." };
  console.error(error);
  return { error: "Terjadi kesalahan. Coba lagi ya." };
}

const int = (v: FormDataEntryValue | null) => Number.parseInt(String(v ?? ""), 10);
const text = (v: FormDataEntryValue | null) => String(v ?? "").trim();

// ============================== SISWA ==============================

export async function placeOrder(
  items: { menu_item_id: number; qty: number }[],
  note: string,
): Promise<ActionState & { orderIds?: number[] }> {
  await requireRole(["siswa"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("place_order", { p_items: items, p_note: note });
  const res = result(error, "Pesanan berhasil dibuat! 🎉");
  return error ? res : { ...res, orderIds: data as number[] };
}

export async function payOrderWithBalance(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["siswa"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("pay_order_with_balance", { p_order_id: int(fd.get("order_id")) });
  return result(error, "Pembayaran dengan saldo berhasil! 💚");
}

export async function submitQrisPayment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["siswa"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_qris_payment", { p_order_id: int(fd.get("order_id")) });
  return result(error, "Terkirim! Admin akan mengecek dan mengonfirmasi pembayaranmu.");
}

// Admin: setujui / tolak pembayaran QRIS (fd.approve = "true" | "false")
export async function confirmPayment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const approve = fd.get("approve") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_payment", {
    p_order_id: int(fd.get("order_id")),
    p_approve: approve,
  });
  return result(error, approve ? "Pembayaran dikonfirmasi ✅" : "Pembayaran ditolak, siswa diberi tahu lewat chat.");
}

// ============================== CHAT ===============================

// Siswa → admin (studentId diabaikan, dipakai percakapan sendiri). Admin → siswa.
// Pesan baru sampai ke layar lewat Supabase Realtime, jadi tidak perlu refresh().
export async function sendMessage(
  studentId: string,
  body: string,
  orderId: number | null,
): Promise<{ error?: string }> {
  await requireRole(["siswa", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_message", {
    p_student_id: studentId,
    p_body: body,
    p_order_id: orderId,
  });
  if (!error) return {};
  if (error.code === "P0001") return { error: error.message };
  console.error(error);
  return { error: "Pesan gagal dikirim. Coba lagi ya." };
}

// ======================= PESANAN (semua peran) ======================

export async function advanceOrder(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin", "penjual"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("advance_order_status", { p_order_id: int(fd.get("order_id")) });
  return result(error, "Status pesanan diperbarui.");
}

export async function cancelOrder(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin", "penjual", "siswa"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_order", { p_order_id: int(fd.get("order_id")) });
  return result(error, "Pesanan dibatalkan, saldo dikembalikan.");
}

// =========================== MENU & STOK ===========================

export async function saveMenuItem(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin", "penjual"]);
  const id = int(fd.get("id"));
  const values = {
    name: text(fd.get("name")),
    emoji: text(fd.get("emoji")) || "🍱",
    price: int(fd.get("price")),
    stock: int(fd.get("stock")),
    is_available: fd.get("is_available") === "on",
  };
  if (values.name.length < 2) return { error: "Nama menu minimal 2 karakter." };
  if (!(values.price > 0)) return { error: "Harga harus lebih dari 0." };
  if (!(values.stock >= 0)) return { error: "Stok tidak boleh negatif." };

  const supabase = await createClient();
  if (id) {
    // RLS memastikan penjual hanya bisa mengubah menu stannya sendiri.
    const { error, count } = await supabase
      .from("menu_items")
      .update(values, { count: "exact" })
      .eq("id", id);
    if (!error && count === 0) return { error: "Menu tidak ditemukan atau bukan milik stanmu." };
    return result(error, "Menu disimpan.");
  }

  const { error } = await supabase
    .from("menu_items")
    .insert({ ...values, stall_id: int(fd.get("stall_id")) });
  return result(error, "Menu baru ditambahkan.");
}

export async function deleteMenuItem(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin", "penjual"]);
  const supabase = await createClient();
  const { error } = await supabase.from("menu_items").delete().eq("id", int(fd.get("id")));
  return result(error, "Menu dihapus.");
}

// ============================== STAN ===============================

export async function toggleStall(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin", "penjual"]);
  const supabase = await createClient();
  const isOpen = fd.get("is_open") === "true";
  const { error, count } = await supabase
    .from("stalls")
    .update({ is_open: isOpen }, { count: "exact" })
    .eq("id", int(fd.get("stall_id")));
  if (!error && count === 0) return { error: "Stan tidak ditemukan." };
  return result(error, isOpen ? "Stan dibuka." : "Stan ditutup.");
}

export async function createStall(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const name = text(fd.get("name"));
  if (name.length < 2) return { error: "Nama stan minimal 2 karakter." };
  const supabase = await createClient();
  const { error } = await supabase.from("stalls").insert({
    name,
    emoji: text(fd.get("emoji")) || "🏪",
    description: text(fd.get("description")) || null,
  });
  return result(error, "Stan baru ditambahkan.");
}

export async function updateStall(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const name = text(fd.get("name"));
  if (name.length < 2 || name.length > 60) return { error: "Nama stan harus 2–60 karakter." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("stalls")
    .update(
      { name, emoji: text(fd.get("emoji")) || "🏪", description: text(fd.get("description")) || null },
      { count: "exact" },
    )
    .eq("id", int(fd.get("stall_id")));
  if (!error && count === 0) return { error: "Stan tidak ditemukan." };
  return result(error, "Info stan disimpan.");
}

export async function assignStallOwner(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_stall_owner", {
    p_stall_id: int(fd.get("stall_id")),
    p_owner_id: text(fd.get("owner_id")) || null,
  });
  return result(error, "Pemilik stan diperbarui.");
}

// ======================== PENGGUNA & SALDO =========================

export async function setUserRole(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const role = text(fd.get("role")) as UserRole;
  if (!["admin", "penjual", "siswa"].includes(role)) return { error: "Peran tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_user_role", { p_user_id: text(fd.get("user_id")), p_role: role });
  return result(error, "Peran diperbarui.");
}

export async function topUpBalance(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("top_up_balance", {
    p_student_id: text(fd.get("student_id")),
    p_amount: int(fd.get("amount")),
  });
  return result(error, "Saldo berhasil ditambahkan.");
}

// ============================ PENGATURAN ============================

const QRIS_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Admin mengunggah gambar QRIS. Nama file unik tiap unggahan supaya tidak tertahan cache.
export async function uploadQris(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireRole(["admin"]);
  const file = fd.get("qris");
  if (!(file instanceof File) || file.size === 0) return { error: "Pilih gambar QRIS dulu." };
  const ext = QRIS_TYPES[file.type];
  if (!ext) return { error: "Format harus PNG, JPG, atau WebP." };
  if (file.size > 2 * 1024 * 1024) return { error: "Ukuran gambar maksimal 2 MB." };

  const supabase = await createClient();
  const { data: old } = await supabase.from("app_settings").select("value").eq("key", "qris_path").maybeSingle();

  const path = `qris-${Date.now()}.${ext}`;
  const { error: upErr } = await supabase.storage.from("app-assets").upload(path, file, { contentType: file.type });
  if (upErr) {
    console.error(upErr);
    return { error: "Gagal mengunggah gambar. Pastikan migrasi app_settings sudah dijalankan." };
  }

  const { error } = await supabase.from("app_settings").upsert({ key: "qris_path", value: path, updated_at: new Date().toISOString() });
  if (error) {
    await supabase.storage.from("app-assets").remove([path]);
    return result(error, "");
  }
  if (old?.value) await supabase.storage.from("app-assets").remove([old.value]);
  return result(null, "QRIS berhasil diperbarui.");
}

export async function removeQris(): Promise<ActionState> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data: old } = await supabase.from("app_settings").select("value").eq("key", "qris_path").maybeSingle();
  const { error } = await supabase.from("app_settings").delete().eq("key", "qris_path");
  if (!error && old?.value) await supabase.storage.from("app-assets").remove([old.value]);
  return result(error, "QRIS dihapus.");
}
