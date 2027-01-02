import type { Metadata } from "next";
import { Setup } from "@/components/auth/setup";

export const metadata: Metadata = { title: "Installation" };
export default function Page() {
  return <Setup />;
}
