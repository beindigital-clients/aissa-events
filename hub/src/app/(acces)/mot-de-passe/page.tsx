import type { Metadata } from "next";
import { PasswordLink } from "@/components/auth/password-link";

export const metadata: Metadata = { title: "Mot de passe" };
export default function Page() {
  return <PasswordLink />;
}
