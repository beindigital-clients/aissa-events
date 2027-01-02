import { Suspense } from "react";
import { Rows } from "@/components/kit";
import { ClientsPage } from "@/features/clients/clients-page";

export const metadata = { title: "Clients" };

export default function Page() {
  return <Suspense fallback={<Rows />}><ClientsPage /></Suspense>;
}
