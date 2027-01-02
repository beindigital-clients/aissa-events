"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, PencilIcon, PlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton, CopyButton, DayInput, Facts, Panel, Pick, QtyInput, Section } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { isDay, momentLabel, relativeDay, shortDay } from "@shared/dates";
import { DECOR_STYLES, INSURANCE_STATUS } from "@shared/labels";
import { useInvoiceActions } from "./invoice-actions";
import { AllGood, Nothing, useDossier, type Dossier } from "./shared";

export function FollowUp() {
  const { d, closed } = useDossier();
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-5">
        {closed ? null : <Now />}
        <div className="xl:hidden"><ClientSide /></div>
        {d.manual.length ? <Manual /> : null}
        <Tasks />
        <Journal />
      </div>
      <div className="flex flex-col gap-5">
        <div className="max-xl:hidden"><ClientSide /></div>
        <Notes key={d.event._id} />
      </div>
    </div>
  );
}

/** Chaque action se fait ici, ou mène à l'endroit exact où elle se fait. */
function Now() {
  const router = useRouter();
  const { d, goTab, open } = useDossier();
  const ask = useSave(api.dossier.askInsurance);
  const task = useSave(api.dossier.setTask);
  const invoices = useInvoiceActions();
  const act = async (a: Dossier["actions"][number]) => {
    switch (a.kind) {
      case "signature":
      case "option":
        return goTab("contrat");
      case "modification":
        return goTab("prestations");
      case "invites":
        return d.quote ? router.push(`/devis/${d.quote._id}/modification?invites=${d.event.choices.guests}`) : undefined;
      case "facture":
        if (!a.invoiceId) return;
        return a.button === "Relancer" ? invoices.remind(a.invoiceId) : open({ kind: "payer", invoiceId: a.invoiceId });
      case "assurance_verifier":
        return goTab("lieu");
      case "assurance_demander": {
        const r = await ask.run({ id: d.event._id }, d.mailReady && d.client?.email ? `Demande envoyée à ${d.client.name}.` : "Demande notée. Il reste à l'envoyer.");
        if (r && !r.sent) open({ kind: "message", text: r.text });
        return;
      }
      case "caution_recevoir":
      case "caution_rendre":
        return open({ kind: a.kind });
      case "etat_sortie":
        return goTab("lieu", { etat: "sortie" });
      case "bilan":
        return goTab("finances");
      case "commande":
        return goTab("prestataires");
      case "tache":
        return a.taskId ? void (await task.run({ id: a.taskId as never, done: true }, `« ${a.title} » : c'est fait.`)) : undefined;
    }
  };
  const busy = ask.pending || task.pending || invoices.pending;
  return (
    <Section title="À faire maintenant" flush>
      {d.actions.length ? (
        <ul className="divide-y border-t">
          {d.actions.map((a, i) => (
            <li key={`${a.kind}${a.invoiceId ?? a.taskId ?? a.orderId ?? a.amendmentId ?? ""}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-3.5">
              <div className="min-w-0 flex-1 basis-56"><p className="font-medium">{a.title}</p><p className={a.rank === 0 ? "text-tone-copper" : "text-muted-foreground"}>{a.detail}</p></div>
              <ActionButton variant={i === 0 ? "default" : "outline"} disabled={busy} icon={a.kind === "tache" ? CheckIcon : undefined} onClick={() => void act(a)}>{a.kind === "tache" ? "C'est fait" : a.button}</ActionButton>
            </li>
          ))}
        </ul>
      ) : (
        <AllGood>{d.event.status === "termine" ? "Il ne reste rien à faire. Le dossier est complet." : d.event.status === "option" ? "Le devis n'est pas encore envoyé." : "Rien d'urgent. Les prochaines étapes sont ci-dessous."}</AllGood>
      )}
    </Section>
  );
}

function ClientSide() {
  const { d, closed } = useDossier();
  const [edit, setEdit] = useState(false);
  const { event: e, quote } = d;
  const c = e.choices;
  const signed = e.status === "confirme" || e.status === "termine";
  const yes = (s: string) => <span className="text-tone-green">{s}</span>;
  const wait = (s: string) => <span className="text-tone-amber">{s}</span>;
  return (
    <Section title="Côté client" action={closed || !signed ? undefined : <Button variant="outline" onClick={() => setEdit(true)}><PencilIcon data-icon="inline-start" />Modifier</Button>}>
      <Facts
        items={[
          { label: "Devis et contrat", value: quote?.signature ? yes("Signés") : closed ? "Non signés" : wait("À signer") },
          ...(signed
            ? [
                { label: "Nombre d'invités", value: c.guests !== undefined && c.guests !== e.guests ? wait(`${c.guests} annoncés, ${e.guests} au devis`) : c.guestsConfirmedAt ? yes(`${e.guests} confirmés`) : wait("À confirmer") },
                ...(d.hasDecor || c.style ? [{ label: "Style de décoration", value: c.style ? yes(c.style) : wait("À choisir") }] : []),
                ...(e.venue === "espace" ? [{ label: "Assurance", value: e.insurance.status === "verifiee" ? yes("Vérifiée") : wait(INSURANCE_STATUS[e.insurance.status].label) }] : []),
              ]
            : []),
        ]}
      />
      {c.note ? <blockquote className="mt-4 rounded-lg bg-muted px-4 py-3 break-words whitespace-pre-wrap">{c.note}</blockquote> : null}
      {edit ? <ChoicesPanel onClose={() => setEdit(false)} /> : null}
    </Section>
  );
}

function ChoicesPanel({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const e = d.event;
  const save = useSave(api.dossier.saveChoices);
  const [guests, setGuests] = useState<number | undefined>(e.choices.guests ?? e.guests);
  const [style, setStyle] = useState(e.choices.style ?? "");
  const [note, setNote] = useState(e.choices.note ?? "");
  const bad = guests === undefined || guests < 1 || !Number.isInteger(guests);
  const submit = async () => {
    if (bad) return;
    if ((await save.run({ id: e._id, guests, style: style || undefined, note }, guests === e.guests ? "Choix du client enregistrés." : "Choix enregistrés. Préparez la modification du devis.")) !== undefined) onClose();
  };
  return (
    <Panel open onClose={onClose} title="Choix du client" description="Ce que le client vous a dit de vive voix. Il peut aussi le remplir dans son espace." footer={<><Button variant="outline" onClick={onClose}>Revenir</Button><ActionButton pending={save.pending} disabled={bad} onClick={() => void submit()}>Enregistrer</ActionButton></>}>
      <FieldGroup>
        <Field data-invalid={bad}>
          <FieldLabel htmlFor={`${ids}-g`}>Nombre d&apos;invités</FieldLabel>
          <QtyInput id={`${ids}-g`} qty={guests} onQty={setGuests} className="w-32" aria-invalid={bad} />
          {bad ? <FieldError>Indiquez un nombre entier.</FieldError> : <FieldDescription>{guests === e.guests ? "C'est le nombre prévu au devis : il sera confirmé." : `Le devis prévoit ${e.guests} invités. Une modification sera à préparer.`}</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${ids}-s`}>Style de décoration</FieldLabel>
          <div className="flex gap-2">
            <Pick id={`${ids}-s`} value={style || undefined} onChange={setStyle} options={style && !(DECOR_STYLES as readonly string[]).includes(style) ? [...DECOR_STYLES, style] : DECOR_STYLES} />
            {style ? <Button variant="ghost" onClick={() => setStyle("")}>Effacer</Button> : null}
          </div>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${ids}-n`}>Ses demandes</FieldLabel>
          <Textarea id={`${ids}-n`} value={note} onChange={(x) => setNote(x.target.value)} rows={5} maxLength={2000} placeholder="Allergies, musique, surprise prévue" />
        </Field>
      </FieldGroup>
    </Panel>
  );
}

/** Messages préparés que la messagerie n'a pas pu envoyer. */
function Manual() {
  const { d } = useDossier();
  const sent = useSave(api.outbox.markSent);
  return (
    <Section title="Messages à envoyer vous-même" description="Copiez le message, envoyez-le, puis cochez." flush>
      <ul className="divide-y border-t">
        {d.manual.map((m) => (
          <li key={m._id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-3.5">
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium break-words">{m.subject}</p><p className="break-words text-muted-foreground">Pour {m.toName || m.to}{m.error ? `. ${m.error}` : ""}</p></div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={m.body} done="Message copié." />
              <ActionButton variant="outline" icon={CheckIcon} pending={sent.pending} onClick={() => void sent.run({ id: m._id }, "Message noté comme envoyé.")}>C&apos;est envoyé</ActionButton>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

type Task = Dossier["tasks"][number];
function Tasks() {
  const { d, closed, open } = useDossier();
  const toggle = useSave(api.dossier.setTask);
  const [edit, setEdit] = useState<Task | "new" | null>(null);
  const change = (t: Task, done: boolean) => {
    // l'acompte et le solde se cochent en enregistrant le paiement
    const due = done && (t.key === "acompte" || t.key === "solde") ? d.invoices.find((i) => i.kind === t.key && (i.status === "emise" || i.status === "prevue")) : undefined;
    if (due) return open({ kind: "payer", invoiceId: due._id });
    void toggle.run({ id: t._id, done });
  };
  return (
    <Section title="Préparation" description={d.tasks.length ? `${d.tasks.filter((t) => t.doneAt !== undefined).length} sur ${d.tasks.length} étapes` : undefined} action={closed ? undefined : <Button variant="outline" onClick={() => setEdit("new")}><PlusIcon data-icon="inline-start" />Ajouter une étape</Button>} flush>
      {d.tasks.length ? (
        <ul className="divide-y border-t">
          {d.tasks.map((t) => {
            const done = t.doneAt !== undefined;
            const late = !done && !closed && t.dueOn < d.today;
            return (
              <li key={t._id} className="flex items-center gap-2 pr-3 pl-5">
                <label className={cn("flex min-h-14 min-w-0 flex-1 items-center gap-4 py-2", !closed && "cursor-pointer")}>
                  <Checkbox className="size-5 rounded-md" checked={done} disabled={closed} onCheckedChange={(x) => change(t, x === true)} />
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                    <span className={cn("min-w-0 basis-52 break-words", done ? "text-muted-foreground" : "font-medium", "grow")}>{t.label}</span>
                    <span className="flex gap-x-4 text-muted-foreground">
                      <span className={cn("tnum sm:w-44", late && "text-tone-copper")}>{shortDay(t.dueOn, d.today)}{done ? "" : late ? ", en retard" : `, ${relativeDay(t.dueOn, d.today)}`}</span>
                      <span className="sm:w-24">{t.who}</span>
                    </span>
                  </span>
                </label>
                {closed ? null : <Button variant="ghost" size="icon" aria-label={`Modifier : ${t.label}`} onClick={() => setEdit(t)}><PencilIcon /></Button>}
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>{d.event.status === "option" ? "La liste de préparation se crée à la signature du devis." : "Aucune étape pour le moment."}</Nothing>
      )}
      {edit ? <TaskPanel key={edit === "new" ? "new" : edit._id} task={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </Section>
  );
}

function TaskPanel({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const save = useSave(api.dossier.saveTask);
  const remove = useSave(api.dossier.removeTask);
  const [label, setLabel] = useState(task?.label ?? "");
  const [dueOn, setDueOn] = useState(task?.dueOn ?? (d.event.date > d.today ? d.today : d.event.date));
  const [who, setWho] = useState(task?.who ?? "Aïssa");
  const [tried, setTried] = useState(false);
  const submit = async () => {
    setTried(true);
    if (!label.trim() || !isDay(dueOn)) return;
    if ((await save.run({ eventId: d.event._id, id: task?._id, label, dueOn, who }, task ? "Étape modifiée." : "Étape ajoutée.")) !== undefined) onClose();
  };
  return (
    <Panel
      open
      onClose={onClose}
      title={task ? "Modifier l'étape" : "Nouvelle étape"}
      footer={
        <>
          {task ? <ActionButton variant="ghost" className="mr-auto text-destructive" pending={remove.pending} onClick={() => void remove.run({ id: task._id }, "Étape supprimée.").then((r) => r !== undefined && onClose())}>Supprimer</ActionButton> : <Button variant="outline" onClick={onClose}>Revenir</Button>}
          <ActionButton type="submit" form={`${ids}-form`} pending={save.pending}>{task ? "Enregistrer" : "Ajouter"}</ActionButton>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={(x) => { x.preventDefault(); void submit(); }}>
        <FieldGroup>
          <Field data-invalid={tried && !label.trim()}>
            <FieldLabel htmlFor={`${ids}-l`}>À faire</FieldLabel>
            <Input id={`${ids}-l`} value={label} onChange={(x) => setLabel(x.target.value)} maxLength={160} aria-invalid={tried && !label.trim()} />
            {tried && !label.trim() ? <FieldError>Décrivez ce qu&apos;il y a à faire.</FieldError> : null}
          </Field>
          <Field data-invalid={tried && !isDay(dueOn)}>
            <FieldLabel htmlFor={`${ids}-d`}>Pour le</FieldLabel>
            <DayInput id={`${ids}-d`} day={dueOn} onDay={setDueOn} aria-invalid={tried && !isDay(dueOn)} />
            {tried && !isDay(dueOn) ? <FieldError>Choisissez une date.</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${ids}-w`}>Qui s&apos;en occupe</FieldLabel>
            <Input id={`${ids}-w`} value={who} onChange={(x) => setWho(x.target.value)} maxLength={60} />
          </Field>
        </FieldGroup>
      </form>
    </Panel>
  );
}

function Notes() {
  const ids = useId();
  const { d } = useDossier();
  const saved = d.event.notes ?? "";
  const save = useSave(api.dossier.saveNotes);
  const [text, setText] = useState<string | null>(null);
  const dirty = text !== null && text.trim() !== saved.trim();
  return (
    <Section title={<label htmlFor={ids}>Vos notes</label>} description="Le client ne les voit pas.">
      <div className="flex flex-col gap-3">
        <Textarea id={ids} value={text ?? saved} onChange={(x) => setText(x.target.value)} rows={5} maxLength={5000} />
        {dirty ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setText(null)}>Abandonner</Button>
            <ActionButton variant="outline" pending={save.pending} onClick={() => void save.run({ id: d.event._id, notes: text ?? "" }, "Notes enregistrées.").then((r) => r !== undefined && setText(null))}>Enregistrer</ActionButton>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

function Journal() {
  const { d } = useDossier();
  const [all, setAll] = useState(false);
  if (!d.journal.length) return null;
  const shown = all ? d.journal : d.journal.slice(0, 6);
  return (
    <Section title="Journal" flush>
      <ul className="divide-y border-t">
        {shown.map((j) => (
          <li key={j._id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-5 py-3">
            <span className="min-w-0 flex-1 basis-56 break-words">{j.text}</span>
            <span className="tnum text-xs text-muted-foreground">{momentLabel(j.at, d.today)}</span>
          </li>
        ))}
      </ul>
      {d.journal.length > 6 ? <div className="border-t p-2 text-center"><Button variant="ghost" onClick={() => setAll(!all)}>{all ? "Réduire" : `Afficher les ${d.journal.length - 6} autres`}</Button></div> : null}
    </Section>
  );
}
