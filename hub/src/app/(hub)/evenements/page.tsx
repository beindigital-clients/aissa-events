import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { EventsScreen } from "@/features/events/screen";

export const metadata = { title: "Événements" };
export default function EventsPage() {
  return <Suspense fallback={<Page><Rows /></Page>}><EventsScreen /></Suspense>;
}
