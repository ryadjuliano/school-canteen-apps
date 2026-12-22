"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { ActionState } from "@/lib/types";
import { requestPasswordReset, updatePassword } from "./password-actions";

const input =
  "w-full rounded-xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-emerald-500";

export function PasswordForm({ mode }: { mode: "request" | "update" }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    mode === "request" ? requestPasswordReset : updatePassword,
    {},
  );
  const fields =
    mode === "request"
      ? [{ name: "email", label: "Email", type: "email", auto: "email" }]
      : [
          { name: "password", label: "Password baru", type: "password", auto: "new-password" },
          { name: "confirm_password", label: "Ulangi password baru", type: "password", auto: "new-password" },
        ];

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold">{mode === "request" ? "Lupa password 🔑" : "Buat password baru 🔒"}</h1>
        <p className="mt-1 text-slate-500">
          {mode === "request" ? "Kami kirim link reset ke email kamu." : "Minimal 8 karakter."}
        </p>
        <form action={action} className="mt-8 space-y-5">
          {fields.map((f) => (
            <label key={f.name} className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">{f.label}</span>
              <input name={f.name} type={f.type} autoComplete={f.auto} required className={input} />
            </label>
          ))}
          {state.error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">⚠️ {state.error}</p>}
          {state.success && (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">✅ {state.success}</p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {pending ? "Sebentar ya..." : mode === "request" ? "Kirim link reset" : "Simpan password"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm">
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            Kembali ke halaman masuk
          </Link>
        </p>
      </div>
    </main>
  );
}
