import { Suspense } from "react";
import { AuthFrame } from "@/components/auth/frame";

export default function AccessLayout({ children }: { children: React.ReactNode }) {
  return <AuthFrame><Suspense>{children}</Suspense></AuthFrame>;
}
