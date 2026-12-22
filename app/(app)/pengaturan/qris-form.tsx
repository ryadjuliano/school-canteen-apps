"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "../action-form";
import { removeQris, uploadQris } from "../actions";

export function QrisForm({ currentUrl }: { currentUrl: string | null }) {
  const [preview, setPreview] = useState<string | null>(null);
  const shown = preview ?? currentUrl;

  return (
    <div className="grid items-start gap-6 sm:grid-cols-2">
      <div className="flex min-h-64 items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-4">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="QRIS kantin" className="max-h-72 rounded-xl" />
        ) : (
          <p className="text-center text-sm text-slate-500">Belum ada QRIS. Unggah gambarnya di samping.</p>
        )}
      </div>

      <div className="space-y-4">
        <ActionForm action={uploadQris} className="space-y-3">
          <input
            type="file"
            name="qris"
            accept="image/png,image/jpeg,image/webp"
            required
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPreview(f ? URL.createObjectURL(f) : null);
            }}
            className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-emerald-50 file:px-4 file:py-2 file:font-semibold file:text-emerald-700 hover:file:bg-emerald-100"
          />
          <p className="text-xs text-slate-500">PNG, JPG, atau WebP, maksimal 2 MB.</p>
          <SubmitButton>⬆️ {currentUrl ? "Ganti QRIS" : "Unggah QRIS"}</SubmitButton>
        </ActionForm>

        {currentUrl && (
          <ActionForm action={removeQris} confirm="Hapus QRIS? Siswa tidak bisa bayar QRIS sampai kamu unggah lagi.">
            <SubmitButton variant="danger">Hapus QRIS</SubmitButton>
          </ActionForm>
        )}
      </div>
    </div>
  );
}
