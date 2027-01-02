import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { FinancesScreen } from "@/features/finances/screen";
import { AdminOnly } from "@/features/settings/admin-only";

export const metadata = { title: "Finances" };
export default function FinancesPage() {
  return <Suspense fallback={<Page><Rows /></Page>}><AdminOnly title="Finances"><FinancesScreen /></AdminOnly></Suspense>;
}
