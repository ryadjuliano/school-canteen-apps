"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ChatMessage } from "@/lib/types";
import { sendMessage } from "../actions";

type Props = {
  studentId: string; // pemilik percakapan
  meId: string;
  initial: ChatMessage[];
  orderId: number | null; // pesanan yang sedang dibahas (opsional)
  otherName: string;
};

// Chat siswa ↔ admin. Pesan baru masuk lewat Supabase Realtime (dibatasi RLS).
export function ChatBox({ studentId, meId, initial, orderId, otherName }: Props) {
  const [messages, setMessages] = useState(initial);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [attach, setAttach] = useState(orderId !== null);
  const bottom = useRef<HTMLDivElement>(null);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);

  const merge = useCallback(
    (incoming: ChatMessage[]) =>
      setMessages((prev) => {
        const byId = new Map(prev.map((m) => [m.id, m]));
        incoming.forEach((m) => byId.set(m.id, m));
        return [...byId.values()].sort((a, b) => a.id - b.id);
      }),
    [],
  );

  // Ambil ulang percakapan (dilindungi RLS, jadi aman dipanggil kapan saja).
  const refetch = useCallback(async () => {
    const { data } = await createClient()
      .from("messages")
      .select("id, student_id, sender_id, order_id, body, created_at")
      .eq("student_id", studentId)
      .order("id");
    if (data) merge(data as ChatMessage[]);
  }, [studentId, merge]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`chat-${studentId}`)
      // 1) Perubahan tabel (butuh tabel ada di publication supabase_realtime)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `student_id=eq.${studentId}` },
        (payload) => merge([payload.new as ChatMessage]),
      )
      // 2) "Ping" dari lawan bicara: tanpa isi pesan, penerima mengambil sendiri lewat RLS
      .on("broadcast", { event: "ping" }, () => void refetch())
      .subscribe();
    channelRef.current = channel;

    // 3) Jaring pengaman: cek berkala + saat tab kembali aktif
    const timer = setInterval(() => void refetch(), 8000);
    const onVisible = () => document.visibilityState === "visible" && void refetch();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [studentId, merge, refetch]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const send = () => {
    const text = body.trim();
    if (!text) return;
    setError(undefined);
    startTransition(async () => {
      const res = await sendMessage(studentId, text, attach ? orderId : null);
      if (res.error) {
        setError(res.error);
        return;
      }
      setBody("");
      await refetch();
      // Beri tahu lawan bicara supaya langsung mengambil pesan baru.
      void channelRef.current?.send({ type: "broadcast", event: "ping", payload: {} });
    });
  };

  return (
    <div className="flex h-[70vh] flex-col overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
      <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada pesan. Tulis pesan pertamamu ke {otherName} 👋
          </p>
        )}
        {messages.map((m) => {
          const mine = m.sender_id === meId;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm ${
                  mine ? "rounded-br-sm bg-emerald-600 text-white" : "rounded-bl-sm bg-slate-100 text-slate-800"
                }`}
              >
                {m.order_id && (
                  <p className={`mb-1 text-xs font-semibold ${mine ? "text-emerald-100" : "text-slate-500"}`}>
                    🧾 Pesanan #{m.order_id}
                  </p>
                )}
                <p className="break-words whitespace-pre-wrap">{m.body}</p>
                <p className={`mt-1 text-right text-[10px] ${mine ? "text-emerald-100" : "text-slate-400"}`}>
                  {formatDateTime(m.created_at)}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      <div className="border-t border-slate-100 p-3 sm:p-4">
        {orderId !== null && (
          <label className="mb-2 flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
            Kaitkan dengan pesanan #{orderId}
          </label>
        )}
        {error && <p className="mb-2 text-xs text-red-600">⚠️ {error}</p>}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={1000}
            placeholder="Tulis pesan..."
            className="min-w-0 flex-1 rounded-xl border-2 border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={pending || !body.trim()}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Kirim
          </button>
        </form>
      </div>
    </div>
  );
}
