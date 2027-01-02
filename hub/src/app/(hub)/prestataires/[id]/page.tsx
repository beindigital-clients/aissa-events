import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { VendorPage } from "@/features/vendors/vendor-page";

export default async function Route({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense fallback={<Page><Rows /></Page>}><VendorPage id={id} /></Suspense>;
}
