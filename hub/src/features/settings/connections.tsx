"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ActionButton, CopyButton, Facts, Rows, Section, StatusBadge } from "@/components/kit";
import { useSave } from "@/lib/save";
import { capital, momentLabel } from "@shared/dates";

const State = ({ on }: { on: boolean }) => <StatusBadge label={on ? "Branché" : "Pas encore branché"} tone={on ? "success" : "warning"} />;
const when = (at: number | null | undefined): string => (at ? capital(momentLabel(at)) : "Pas encore");

/** Ce qui reste à faire, avec les noms à transmettre : jamais une valeur secrète. */
function Missing({ names, children }: { names: string[]; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="max-w-prose">{children}</p>
      <details className="w-full">
        <summary className="flex min-h-10 w-fit cursor-pointer items-center rounded-sm text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Pour la personne qui installe le hub</summary>
        <p className="text-muted-foreground">Variables à renseigner dans Convex : <span className="font-mono text-[0.9em] text-foreground [overflow-wrap:anywhere]">{names.join(", ")}</span></p>
        <CopyButton className="mt-2" text={names.join("\n")} label="Copier la liste" done="Liste copiée." />
      </details>
    </div>
  );
}

export function Connections() {
  const c = useQuery(api.settings.connections, {});
  const test = useSave(api.settings.testMail);
  const guide = useSave(api.settings.showGuide);
  if (!c) return <Section flush><Rows /></Section>;
  const { mail, site } = c;
  const failing = mail.lastFailed && (!mail.lastSent || mail.lastFailed.createdAt > (mail.lastSent.sentAt ?? 0));
  return (
    <>
      <Section title="Envoi des e-mails" action={<State on={mail.ready} />}>
        {mail.ready ? (
          <div className="flex flex-col items-start gap-5">
            <Facts className="w-full" items={[{ label: "Adresse d'envoi", value: mail.from ?? "" }, { label: "Dernier envoi réussi", value: mail.lastSent ? `${when(mail.lastSent.sentAt)}, à ${mail.lastSent.to}` : "Pas encore" }, ...(failing ? [{ label: "Dernier échec", value: `${when(mail.lastFailed!.createdAt)}. ${mail.lastFailed!.error ?? ""}` }] : [])]} />
            <div className="flex flex-wrap gap-2">
              <ActionButton variant="outline" pending={test.pending} onClick={() => void test.run({}, "Message d'essai envoyé. Regardez votre boîte dans une minute.")}>M&apos;envoyer un essai</ActionButton>
              <Button asChild variant="ghost"><Link href="/reglages?section=messages">Voir les messages</Link></Button>
            </div>
          </div>
        ) : <Missing names={mail.missing}>Rien n&apos;est bloqué : le hub prépare chaque message, vous le copiez et l&apos;envoyez depuis votre propre boîte. Une fois la messagerie branchée, tout part seul.</Missing>}
      </Section>
      <Section title="Demandes du site" action={<State on={site.inbox} />}>
        {site.inbox ? <Facts className="w-full" items={[{ label: "Dernière demande reçue", value: when(site.lastRequestAt) }]} /> : <Missing names={site.missing.filter((n) => n === "HUB_INTAKE_SECRET")}>Le formulaire du site pourra déposer chaque demande directement dans « Demandes ». D&apos;ici là, ajoutez-les à la main.</Missing>}
      </Section>
      <Section title="Modification du site" action={<State on={site.editor} />}>
        {site.editor ? <div className="flex flex-col items-start gap-5"><Facts className="w-full" items={[{ label: "Dernière mise en ligne", value: when(site.lastPublishAt) }]} /><Button asChild variant="outline"><Link href="/site">Modifier le site</Link></Button></div> : <Missing names={site.missing.filter((n) => n !== "HUB_INTAKE_SECRET")}>Vous pourrez changer les textes et les photos du site depuis le hub.</Missing>}
      </Section>
      {c.guideHidden ? <Section title="Premiers pas"><div className="flex flex-wrap items-center justify-between gap-3"><p>Le guide de démarrage est masqué sur l&apos;accueil.</p><ActionButton variant="outline" pending={guide.pending} onClick={() => void guide.run({ show: true }, "Le guide est de retour sur l'accueil.")}>Le montrer à nouveau</ActionButton></div></Section> : null}
    </>
  );
}
