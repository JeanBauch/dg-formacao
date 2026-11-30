import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/ui/auth/forgot-password-form";
import { texts } from "@/ui/auth/texts";

export const metadata: Metadata = { title: texts.forgotPassword.title };

// "Esqueci minha senha" (/esqueci-a-senha), a static page: the form asks for
// the reset's link over Better Auth's HTTP.
export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">{texts.forgotPassword.title}</h1>
      <p>{texts.forgotPassword.instructions}</p>
      <ForgotPasswordForm />
      <p>
        <Link href="/entrar" className="underline">
          {texts.forgotPassword.signInLink}
        </Link>
      </p>
    </>
  );
}
