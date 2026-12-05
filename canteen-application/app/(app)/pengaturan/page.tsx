import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { getQrisUrl } from "@/lib/qris";
import { Card, CardTitle, PageHeader } from "../ui";
import { QrisForm } from "./qris-form";

export const metadata: Metadata = { title: "Pengaturan · KantinKu" };

export default async function PengaturanPage() {
  await requireRole(["admin"]);
  const qrisUrl = await getQrisUrl();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Pengaturan" subtitle="Atur hal-hal umum kantin." />
      <Card>
        <CardTitle
          title="📱 QRIS Pembayaran"
          subtitle="Gambar ini ditampilkan ke siswa saat memilih bayar QRIS."
        />
        <div className="mt-5">
          <QrisForm currentUrl={qrisUrl} />
        </div>
      </Card>
    </div>
  );
}
