"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { CheckIcon, MailIcon, SendIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { OutMail } from "@convex/outboxView";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ActionButton, Choice, CopyButton, EmptyState, Panel, Rows, Section, StatusBadge } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { useSave } from "@/lib/save";
import { capital, momentLabel } from "@shared/dates";
import type { Label } from "@shared/labels";

const STATUS: Record<OutMail["status"], Label> = { attente: { label: "Part dans un instant", tone: "info" }, envoye: { label: "Envoyé", tone: "success" }, echec: { label: "Non parti", tone: "danger" }, manuel: { label: "À envoyer vous-même", tone: "warning" } };

export function Messages() {
  const at = useAddress();
  const only = at.get("vue") === "tous" ? "tous" : "attente";
  const d = useQuery(api.outboxView.list, { only });
  const id = at.get("message");
  return (
    <>
      <Choice label="Messages à montrer" value={only} onChange={(v) => at.push({ vue: v === "tous" ? v : null })} options={[{ value: "attente", label: "En attente", count: d?.pending }, { value: "tous", label: "Tous" }]} className="w-fit" />
      <Section title={only === "tous" ? "Tous les messages" : "Messages en attente"} description={d && !d.ready ? "La messagerie n'est pas branchée : copiez chaque message et envoyez-le depuis votre propre boîte." : undefined} flush>
        {!d ? <Rows /> : d.rows.length ? (
          <ul className="divide-y border-t">
            {d.rows.map((m) => (
              <li key={m._id}>
                <button type="button" onClick={() => at.push({ message: m._id })} className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset max-sm:flex-col max-sm:items-start max-sm:gap-2">
                  <span className="min-w-0"><span className="block font-medium">{m.subject}</span><span className="block text-muted-foreground [overflow-wrap:anywhere]">{m.toName || m.to}, {momentLabel(m.at).toLowerCase()}</span></span>
                  <StatusBadge {...STATUS[m.status]} />
                </button>
              </li>
            ))}
          </ul>
        ) : <div className="border-t"><EmptyState icon={MailIcon} title={only === "tous" ? "Aucun message pour le moment" : "Aucun message en attente"} text={only === "tous" ? "Les devis, factures et rappels que vous envoyez apparaîtront ici." : "Tous vos messages sont partis."} /></div>}
      </Section>
      {id ? <Message id={id} ready={d?.ready ?? false} onClose={() => at.replace({ message: null })} /> : null}
    </>
  );
}

function Message({ id, ready, onClose }: { id: string; ready: boolean; onClose: () => void }) {
  const m = useQuery(api.outboxView.get, { id });
  const retry = useSave(api.outbox.retry);
  const sent = useSave(api.outbox.markSent);
  if (!m) return <Panel open onClose={onClose} title="Message">{m === null ? <p className="text-muted-foreground">Ce message n&apos;existe plus.</p> : <Rows n={4} className="p-0" />}</Panel>;
  const open = m.status === "echec" || m.status === "manuel";
  const busy = retry.pending || sent.pending;
  return (
    <Panel
      open
      onClose={onClose}
      title={m.subject}
      description={`${m.kind}, pour ${m.toName ? `${m.toName} (${m.to})` : m.to}`}
      footer={open ? (
        <>
          <ActionButton variant={ready ? "outline" : "default"} icon={CheckIcon} disabled={busy} pending={sent.pending} onClick={() => void sent.run({ id: m._id }, "Message marqué comme envoyé.").then((r) => r !== undefined && onClose())}>Marquer comme envoyé</ActionButton>
          {ready && m.text !== null ? <ActionButton icon={SendIcon} disabled={busy} pending={retry.pending} onClick={() => void retry.run({ id: m._id }, "Le message repart.")}>Renvoyer</ActionButton> : null}
        </>
      ) : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge {...STATUS[m.status]} /><span className="text-muted-foreground">{capital(momentLabel(m.at))}</span></div>
      {m.error ? <Alert role="note" variant="danger"><AlertTitle>{m.error}</AlertTitle><AlertDescription>{m.text === null ? "Créez un nouveau lien dans « Accès de l'équipe », puis remettez-le à la personne." : "Vérifiez l'adresse, puis renvoyez le message ou copiez-le dans votre propre boîte."}</AlertDescription></Alert> : null}
      {m.text === null ? <p className="text-muted-foreground">Ce message contient un lien personnel. Il n&apos;est pas affiché.</p> : (
        <>
          <p className="rounded-lg bg-muted p-4 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{m.text}</p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={m.text} label="Copier le message" done="Message copié." />
            {open ? <Button asChild variant="outline"><a href={`mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}`}><MailIcon data-icon="inline-start" />Ouvrir dans ma messagerie</a></Button> : null}
            {m.href ? <Button asChild variant="ghost"><Link href={m.href}>Voir le dossier</Link></Button> : null}
          </div>
        </>
      )}
    </Panel>
  );
}
