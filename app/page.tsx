import { redirect } from "next/navigation";

// Halaman ini hanya mengalihkan, jadi tidak ada yang bisa divalidasi "instant".
export const instant = false;

export default function Home() {
  redirect("/dashboard");
}
