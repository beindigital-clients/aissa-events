import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { VendorsPage } from "@/features/vendors/vendors-page";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><VendorsPage /></Suspense>;
}
