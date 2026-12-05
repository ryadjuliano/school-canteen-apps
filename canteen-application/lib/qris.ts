import "server-only";
import { createClient } from "@/lib/supabase/server";

// URL publik gambar QRIS yang diunggah admin (null jika belum ada).
export async function getQrisUrl(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("value").eq("key", "qris_path").maybeSingle();
  if (!data?.value) return null;
  return supabase.storage.from("app-assets").getPublicUrl(data.value).data.publicUrl;
}
