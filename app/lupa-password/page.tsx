import type { Metadata } from "next";
import { PasswordForm } from "../auth/password-form";

export const metadata: Metadata = { title: "Lupa Password · KantinKu" };

export default function LupaPasswordPage() {
  return <PasswordForm mode="request" />;
}
