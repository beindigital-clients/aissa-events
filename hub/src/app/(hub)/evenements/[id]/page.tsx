import { Suspense } from "react";
import { Page, Rows } from "@/components/kit";
import { DossierScreen } from "@/features/events/dossier/screen";

export const metadata = { title: "Dossier de l'événement" };
export default async function DossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense fallback={<Page><Rows /></Page>}><DossierScreen key={id} id={id} /></Suspense>;
}
