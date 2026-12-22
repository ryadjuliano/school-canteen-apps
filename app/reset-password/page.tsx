import type { Metadata } from "next";
import { PasswordForm } from "../auth/password-form";

export const metadata: Metadata = { title: "Password Baru · KantinKu" };

export default function ResetPasswordPage() {
  return <PasswordForm mode="update" />;
}
