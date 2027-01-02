"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarCheckIcon, CheckIcon, EuroIcon, FileWarningIcon, FolderCheckIcon, InboxIcon, ListTodoIcon, MailWarningIcon, PackageIcon, ShoppingCartIcon, UsersIcon, type LucideIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Todo, TodoIcon } from "@convex/home";
import { Button } from "@/components/ui/button";
import { ActionButton, EmptyState, Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import type { HomeData } from "./home";

const ICON: Record<TodoIcon, LucideIcon> = { demande: InboxIcon, argent: EuroIcon, client: UsersIcon, dossier: FolderCheckIcon, tache: ListTodoIcon, commande: ShoppingCartIcon, materiel: PackageIcon, document: FileWarningIcon, message: MailWarningIcon, jour: CalendarCheckIcon };
const TONE: Record<Todo["tone"], string> = { danger: "text-tone-copper", warning: "text-tone-amber", info: "text-tone-blue", success: "text-tone-green" };
const SHOWN = 7;

/** Sept lignes, les plus pressées d'abord. Le reste s'ouvre sur place. */
export function Todos({ todos, coming }: { todos: Todo[]; coming: HomeData["coming"] }) {
  const [all, setAll] = useState(false);
  const rest = todos.length - SHOWN;
  return (
    <Section title="À faire aujourd'hui" action={todos.length ? <span className="tnum text-muted-foreground">{todos.length}</span> : undefined} flush>
      {todos.length ? (
        <ul className="divide-y border-t">
          {(all ? todos : todos.slice(0, SHOWN)).map((t, n) => <Row key={t.id} t={t} first={n === 0} />)}
        </ul>
      ) : (
        <div className="border-t"><EmptyState icon={CalendarCheckIcon} title="Tout est à jour" text={coming ? `Prochaine échéance ${coming.when} : ${coming.what}.` : "Rien à préparer pour le moment. Les nouvelles demandes apparaîtront ici."} /></div>
      )}
      {rest > 0 ? (
        <Button variant="ghost" className="h-12 w-full rounded-none border-t border-t-border text-primary" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Afficher l'essentiel" : rest > 1 ? `Tout voir : ${rest} autres points` : "Tout voir : 1 autre point"}
        </Button>
      ) : null}
    </Section>
  );
}

function Row({ t, first }: { t: Todo; first: boolean }) {
  const finish = useSave(api.home.finishTask);
  const Icon = ICON[t.icon];
  const variant = first ? "default" : "outline";
  return (
    <li className="flex items-center gap-4 px-5 py-3.5 max-sm:flex-col max-sm:items-start max-sm:gap-2.5">
      <Icon aria-hidden className={cn("size-5 shrink-0 max-sm:hidden", TONE[t.tone])} />
      <div className="min-w-0 flex-1">
        {t.taskId ? <Link href={t.href} className="rounded-sm font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{t.title}</Link> : <p className="font-medium">{t.title}</p>}
        <p className="text-muted-foreground">{t.detail}</p>
      </div>
      {t.taskId ? (
        <ActionButton variant={variant} icon={CheckIcon} pending={finish.pending} aria-label={`C'est fait : ${t.title}`} onClick={() => void finish.run({ id: t.taskId! }, "Étape terminée.")}>{t.button}</ActionButton>
      ) : (
        <Button asChild variant={variant}><Link href={t.href} aria-label={`${t.button} : ${t.title}`}>{t.button}</Link></Button>
      )}
    </li>
  );
}
