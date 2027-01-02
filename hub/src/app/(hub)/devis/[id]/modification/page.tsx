import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { AmendmentPage } from "@/features/quotes/amendment-editor";

export default async function Route({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense fallback={<Page><Rows /></Page>}><AmendmentPage id={id} /></Suspense>;
}
