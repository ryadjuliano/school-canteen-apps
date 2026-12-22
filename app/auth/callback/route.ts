import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Tujuan link konfirmasi email dari Supabase: tukar ?code= menjadi sesi.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");

  // Hanya tujuan yang dikenal, supaya tidak bisa dipakai untuk redirect ke situs lain.
  const next = searchParams.get("next") === "/reset-password" ? "/reset-password" : "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }

  return NextResponse.redirect(`${origin}/login`);
}
