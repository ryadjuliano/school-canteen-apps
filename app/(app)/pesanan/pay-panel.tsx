"use client";

import Link from "next/link";
import { useState } from "react";
import { formatRupiah, formatTime } from "@/lib/format";
import { ActionForm, SubmitButton } from "../action-form";
import { payOrderWithBalance, submitQrisPayment } from "../actions";

// Panel pembayaran siswa untuk pesanan yang belum dibayar: saldo atau QRIS.
export function PayPanel({ orderId, dueAt, total, balance, qrisUrl }: { orderId: number; dueAt: string; total: number; balance: number; qrisUrl: string | null }) {
  const [qris, setQris] = useState(false);
  const enough = balance >= total;

  return (
    <div className="mt-4 space-y-3 rounded-2xl bg-slate-50 p-4">
      <p className="text-sm font-semibold">Bayar pesanan ini</p>
      <p className="text-xs font-medium text-amber-700">
        ⏰ Bayar sebelum {formatTime(dueAt)} WIB, lewat dari itu pesanan batal otomatis.
      </p>

      <div className="flex flex-wrap gap-2">
        <ActionForm action={payOrderWithBalance}>
          <input type="hidden" name="order_id" value={orderId} />
          <fieldset disabled={!enough} className="contents">
            <SubmitButton>💳 Bayar pakai saldo</SubmitButton>
          </fieldset>
        </ActionForm>
        <button
          type="button"
          onClick={() => setQris((v) => !v)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          📱 Bayar QRIS
        </button>
      </div>
      <p className={`text-xs ${enough ? "text-slate-500" : "text-red-600"}`}>
        Saldo kamu {formatRupiah(balance)}
        {!enough && " — tidak cukup untuk pesanan ini."}
      </p>

      {qris && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-center">
          {qrisUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrisUrl} alt="QRIS kantin" className="mx-auto max-h-72 rounded-xl" />
          ) : (
            <p className="rounded-xl bg-amber-50 px-3 py-4 text-xs text-amber-900">
              QRIS belum dipasang admin. Bayar pakai saldo, atau tanya admin lewat chat.
            </p>
          )}
          <ol className="mx-auto max-w-xs list-decimal space-y-1 pl-5 text-left text-xs text-slate-600">
            <li>Scan QRIS di atas dengan e-wallet / m-banking.</li>
            <li>
              Bayar tepat <b>{formatRupiah(total)}</b>.
            </li>
            <li>Setelah bayar, tekan tombol di bawah sebelum batas waktu. Admin akan mengonfirmasi.</li>
          </ol>
          {qrisUrl && (
          <ActionForm action={submitQrisPayment} confirm={`Sudah membayar ${formatRupiah(total)} lewat QRIS?`}>
            <input type="hidden" name="order_id" value={orderId} />
            <SubmitButton>✅ Saya sudah bayar</SubmitButton>
          </ActionForm>
          )}
        </div>
      )}
    </div>
  );
}

export function ChatLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-sm font-semibold text-emerald-700 hover:underline">
      {children}
    </Link>
  );
}
