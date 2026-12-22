"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";

type Props = { role: "siswa" | "penjual"; userId: string };

const TEXT = {
  siswa: (id: number) => `✅ Pesanan #${id} siap diambil!`,
  penjual: (id: number) => `🔔 Pesanan baru #${id} masuk (sudah dibayar).`,
};

const noSubscribe = () => () => {};

// Dipasang di layout: memantau pesanan lalu memberi bunyi + notifikasi.
export function OrderNotifier({ role, userId }: Props) {
  const router = useRouter();
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [asked, setAsked] = useState(false);
  const permission = useSyncExternalStore(
    noSubscribe,
    () => ("Notification" in window ? Notification.permission : "unsupported"),
    () => "unsupported",
  );
  const audio = useRef<AudioContext | null>(null);

  // Browser baru mengizinkan suara setelah user berinteraksi dengan halaman.
  useEffect(() => {
    const unlock = () => {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let seen: Set<number> | null = null; // null = belum pernah dimuat
    let stopped = false;

    const beep = () => {
      const ctx = audio.current;
      if (!ctx) return;
      [0, 0.2].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.2;
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.15);
      });
    };

    // RLS membatasi hasil: siswa = pesanannya, penjual = pesanan stannya.
    const check = async () => {
      let query = supabase.from("orders").select("id");
      query =
        role === "siswa"
          ? query.eq("student_id", userId).eq("status", "siap_diambil")
          : query.eq("status", "menunggu").eq("payment_status", "lunas");
      const { data } = await query;
      if (!data || stopped) return;

      const known = seen;
      const fresh = known ? data.filter((o) => !known.has(o.id)) : [];
      seen = new Set([...(known ?? []), ...data.map((o) => o.id as number)]);
      if (fresh.length === 0) return;

      const added = fresh.map((o) => ({ id: o.id as number, text: TEXT[role](o.id) }));
      setToasts((t) => [...t, ...added]);
      beep();
      if ("Notification" in window && Notification.permission === "granted") {
        added.forEach((a) => new Notification("KantinKu", { body: a.text }));
      }
      router.refresh();
    };

    const channel = supabase
      .channel(`orders-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        void check();
        router.refresh();
      })
      .subscribe();

    // Cadangan kalau realtime terputus
    void check();
    const timer = setInterval(() => void check(), 10000);

    return () => {
      stopped = true;
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [role, userId, router]);

  return (
    <div className="fixed right-4 bottom-4 z-50 flex max-w-xs flex-col items-end gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
          className="rounded-2xl bg-slate-900 px-4 py-3 text-left text-sm font-medium text-white shadow-lg"
        >
          {t.text} <span className="ml-1 text-slate-400">✕</span>
        </button>
      ))}
      {permission === "default" && !asked && (
        <button
          type="button"
          onClick={async () => {
            await Notification.requestPermission();
            setAsked(true);
          }}
          className="rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-lg"
        >
          🔔 Aktifkan notifikasi
        </button>
      )}
    </div>
  );
}
