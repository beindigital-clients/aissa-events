import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { EditQuotePage } from "@/features/quotes/quote-editor";

export default async function Route({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense fallback={<Page><Rows /></Page>}><EditQuotePage id={id} /></Suspense>;
}
