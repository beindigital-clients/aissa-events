import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { OrdersPage } from "@/features/orders/orders-page";

export default function Route() {
  return <Suspense fallback={<Page><Rows /></Page>}><OrdersPage /></Suspense>;
}
