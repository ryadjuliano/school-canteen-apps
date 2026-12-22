"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

export async function requestPasswordReset(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const origin = (await headers()).get("origin") ?? "";
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  if (error) {
    console.error("[reset] gagal:", error.code, error.status, error.message);
    return {
      error:
        error.code === "over_email_send_rate_limit"
          ? "Terlalu banyak email terkirim. Coba lagi nanti."
          : "Gagal mengirim email. Coba lagi ya.",
    };
  }
  // Pesan sama untuk email terdaftar maupun tidak, supaya daftar akun tidak bocor.
  return { success: "Kalau email itu terdaftar, link reset sudah dikirim. Buka di browser yang sama ya." };
}

export async function updatePassword(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Password minimal 8 karakter." };
  if (password !== String(fd.get("confirm_password") ?? "")) return { error: "Konfirmasi password tidak sama." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      error:
        error.code === "same_password"
          ? "Password baru harus berbeda dari yang lama."
          : "Gagal mengubah password. Link mungkin sudah kedaluwarsa, minta link baru.",
    };
  }
  redirect("/dashboard");
}
