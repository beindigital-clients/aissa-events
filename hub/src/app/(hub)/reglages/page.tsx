import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { SettingsScreen } from "@/features/settings/screen";

export const metadata = { title: "Réglages" };
export default function SettingsPage() {
  return <Suspense fallback={<Page><Rows /></Page>}><SettingsScreen /></Suspense>;
}
