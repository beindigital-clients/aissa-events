"use client";

import Link from "next/link";
import { CircleCheckIcon, CircleIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ActionButton, Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import type { HomeData } from "./home";

type Step = NonNullable<HomeData["guide"]>[number];
const TEXT: Record<Step["key"], { title: string; text: string; button: string; href?: string }> = {
  entreprise: { title: "Vérifier vos coordonnées", text: "Adresse, téléphone, SIRET et IBAN : ils figurent sur vos devis et factures.", button: "Remplir", href: "/reglages?section=entreprise" },
  contrat: { title: "Relire votre contrat", text: "Le client le signe en même temps que le devis.", button: "Relire", href: "/reglages?section=contrat" },
  catalogue: { title: "Importer votre catalogue 2026", text: "Vos formules et vos prix, repris du site. Vous pourrez tout modifier.", button: "Importer" },
  messagerie: { title: "Brancher l'envoi des e-mails", text: "En attendant, le hub prépare chaque message et vous le copiez.", button: "Voir", href: "/reglages?section=connexions" },
  site: { title: "Relier votre site", text: "Les demandes du site arriveront toutes seules.", button: "Voir", href: "/reglages?section=connexions" },
};

/** Premiers pas : chaque étape se coche d'après l'état réel du hub, et le guide disparaît avec la dernière. */
export function Guide({ steps }: { steps: Step[] }) {
  const load = useSave(api.catalog.importCatalogue2026);
  const hide = useSave(api.settings.showGuide);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done)?.key;
  return (
    <Section title="Premiers pas" description={`${done} sur ${steps.length} terminés`} action={<ActionButton variant="ghost" pending={hide.pending} onClick={() => void hide.run({ show: false }, "Guide masqué. Vous le retrouvez dans Réglages, Connexions.")}>Masquer</ActionButton>} flush>
      <Progress value={(done / steps.length) * 100} aria-label="Avancement des premiers pas" className="rounded-none" />
      <ol className="divide-y">
        {steps.map((s) => {
          const t = TEXT[s.key];
          const variant = s.key === next ? "default" : "outline";
          return (
            <li key={s.key} className="flex items-center gap-4 px-5 py-3.5 max-sm:flex-wrap max-sm:gap-y-2.5 max-sm:[&>:nth-child(3)]:ml-9">
              {s.done ? <CircleCheckIcon aria-label="Terminé" className="size-5 shrink-0 text-tone-green" /> : <CircleIcon aria-label="À faire" className="size-5 shrink-0 text-control" />}
              <div className="min-w-0 flex-1">
                <p className={s.done ? "text-muted-foreground" : "font-medium"}>{t.title}</p>
                {s.done ? null : <p className="text-muted-foreground">{t.text}</p>}
              </div>
              {s.done ? null : t.href ? <Button asChild variant={variant}><Link href={t.href} aria-label={`${t.button} : ${t.title}`}>{t.button}</Link></Button> : <ActionButton variant={variant} pending={load.pending} onClick={() => void load.run({}, "Catalogue importé. Il reste à compléter vos coûts.")}>{t.button}</ActionButton>}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
