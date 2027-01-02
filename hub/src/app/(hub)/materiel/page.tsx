import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { StockPage } from "@/features/stock/stock-page";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><StockPage /></Suspense>;
}
