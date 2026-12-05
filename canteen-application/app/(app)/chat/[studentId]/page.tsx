import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ChatMessage } from "@/lib/types";
import { PageHeader } from "../../ui";
import { ChatBox } from "../chat-box";

export const metadata: Metadata = { title: "Chat Siswa · KantinKu" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminChatPage({ params, searchParams }: PageProps<"/chat/[studentId]">) {
  const admin = await requireRole(["admin"]);
  const { studentId } = await params;
  const { order } = await searchParams;
  if (!UUID.test(studentId)) notFound();

  const supabase = await createClient();
  const { data: student } = await supabase
    .from("profiles")
    .select("id, full_name, class_name")
    .eq("id", studentId)
    .eq("role", "siswa")
    .maybeSingle();
  if (!student) notFound();

  const { data } = await supabase
    .from("messages")
    .select("id, student_id, sender_id, order_id, body, created_at")
    .eq("student_id", studentId)
    .order("id");
  const orderId = Number.parseInt(String(order ?? ""), 10);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={student.full_name}
        subtitle={student.class_name ? `Kelas ${student.class_name}` : "Siswa"}
      >
        <Link href="/chat" className="text-sm font-semibold text-emerald-700 hover:underline">
          ← Semua percakapan
        </Link>
      </PageHeader>
      <ChatBox
        studentId={studentId}
        meId={admin.id}
        initial={(data ?? []) as ChatMessage[]}
        orderId={Number.isFinite(orderId) ? orderId : null}
        otherName={student.full_name}
      />
    </div>
  );
}
