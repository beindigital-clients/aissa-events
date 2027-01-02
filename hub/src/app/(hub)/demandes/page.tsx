import { Suspense } from "react";
import { Rows } from "@/components/kit";
import { RequestsPage } from "@/features/requests/requests-page";

export const metadata = { title: "Demandes" };

export default function Page() {
  return <Suspense fallback={<Rows />}><RequestsPage /></Suspense>;
}
