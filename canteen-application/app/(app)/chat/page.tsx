import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { ChatMessage } from "@/lib/types";
import { Card, Empty, PageHeader } from "../ui";
import { ChatBox } from "./chat-box";

export const metadata: Metadata = { title: "Chat · KantinKu" };

const COLUMNS = "id, student_id, sender_id, order_id, body, created_at";

export default async function ChatPage({ searchParams }: PageProps<"/chat">) {
  const profile = await requireRole(["siswa", "admin"]);
  const supabase = await createClient();

  if (profile.role === "siswa") {
    const { order } = await searchParams;
    const orderId = Number.parseInt(String(order ?? ""), 10);
    const { data } = await supabase.from("messages").select(COLUMNS).eq("student_id", profile.id).order("id");
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Chat Admin" subtitle="Tanya admin kantin atau konfirmasi pembayaranmu di sini." />
        <ChatBox
          studentId={profile.id}
          meId={profile.id}
          initial={(data ?? []) as ChatMessage[]}
          orderId={Number.isFinite(orderId) ? orderId : null}
          otherName="admin"
        />
      </div>
    );
  }

  // Admin: daftar percakapan, yang terbaru di atas.
  const { data } = await supabase
    .from("messages")
    .select(COLUMNS)
    .order("id", { ascending: false })
    .limit(500);
  const latest = new Map<string, ChatMessage>();
  for (const m of (data ?? []) as ChatMessage[]) if (!latest.has(m.student_id)) latest.set(m.student_id, m);

  const ids = [...latest.keys()];
  const { data: students } = ids.length
    ? await supabase.from("profiles").select("id, full_name, class_name").in("id", ids)
    : { data: [] };
  const names = new Map((students ?? []).map((s) => [s.id, s]));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Chat Siswa" subtitle="Percakapan dengan siswa, termasuk konfirmasi pembayaran." />
      {latest.size === 0 ? (
        <Empty icon="💬">Belum ada pesan dari siswa.</Empty>
      ) : (
        <Card className="divide-y divide-slate-100 !p-2 sm:!p-3">
          {[...latest.values()].map((m) => {
            const s = names.get(m.student_id);
            return (
              <Link
                key={m.student_id}
                href={`/chat/${m.student_id}`}
                className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-slate-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-semibold text-emerald-700">
                  {(s?.full_name ?? "?").charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {s?.full_name ?? "Siswa"}
                    {s?.class_name && <span className="text-slate-500"> · {s.class_name}</span>}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {m.sender_id === m.student_id ? "" : "Kamu: "}
                    {m.body}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{formatDateTime(m.created_at)}</span>
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}
