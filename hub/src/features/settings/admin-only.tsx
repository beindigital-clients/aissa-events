"use client";

import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { LockIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { EmptyState, Page, PageHeader, Rows, Section } from "@/components/kit";

/** Une page réservée à l'administration : les autres lisent pourquoi, au lieu d'une erreur. */
export function AdminOnly({ title, children }: { title: string; children: ReactNode }) {
  const me = useQuery(api.auth.me, {});
  if (!me) return <Page><Rows /></Page>;
  if (me.role === "admin") return children;
  return (
    <Page>
      <PageHeader title={title} />
      <Section><EmptyState icon={LockIcon} title="Réservé à l'administration" text="Votre accès ne permet pas d'ouvrir cette page. Demandez à la personne qui administre le hub." /></Section>
    </Page>
  );
}
