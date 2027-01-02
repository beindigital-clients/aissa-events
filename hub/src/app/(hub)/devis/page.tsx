import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { QuotesPage } from "@/features/quotes/quotes-page";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><QuotesPage /></Suspense>;
}
