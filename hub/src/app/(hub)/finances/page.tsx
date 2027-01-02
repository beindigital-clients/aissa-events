import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { FinancesScreen } from "@/features/finances/screen";

export const metadata = { title: "Finances" };
export default function FinancesPage() {
  return <Suspense fallback={<Page><Rows /></Page>}><FinancesScreen /></Suspense>;
}
