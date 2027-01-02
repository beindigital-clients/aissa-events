import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { CatalogPage } from "@/features/catalog/catalog-page";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><CatalogPage /></Suspense>;
}
