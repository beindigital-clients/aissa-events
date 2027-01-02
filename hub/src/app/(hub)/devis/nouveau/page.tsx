import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { NewQuotePage } from "@/features/quotes/quote-editor";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><NewQuotePage /></Suspense>;
}
