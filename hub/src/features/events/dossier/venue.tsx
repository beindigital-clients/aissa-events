"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { CameraIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, EraserIcon, LockIcon, ShieldCheckIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { ActionButton, Choice, Confirm, Facts, FileButton, Money, MoneyInput, Section, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileLink, useFile } from "@/features/catalog/pieces";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { capital, longDay, momentLabel } from "@shared/dates";
import { DEPOSIT_STATUS, INSURANCE_STATUS, PAY_METHODS, ROOMS } from "@shared/labels";
import { formatCents } from "@shared/money";
import { useAddress } from "../address";
import { useDossier, type Dossier } from "./shared";

type Phase = "entree" | "sortie";
type Sheet = NonNullable<Dossier["entree"]>;
type Room = Sheet["rooms"][number];
type Photo = Room["photos"][number];
const PHASE = { entree: "Entrée", sortie: "Sortie" } as const;

export function Venue() {
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Inventory />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2 xl:grid-cols-1"><Insurance /><Caution /></div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ états des lieux

function Inventory() {
  const { d, closed } = useDossier();
  const address = useAddress();
  const asked = address.get("etat");
  // choisi à l'ouverture : signer l'entrée ne fait pas basculer l'écran sur la sortie
  const [first] = useState<Phase>(d.event.status === "termine" || (d.entree?.signature && d.left <= 0) ? "sortie" : "entree");
  const phase: Phase = asked === "entree" || asked === "sortie" ? asked : first;
  const sheet = d[phase];
  const other = phase === "sortie" ? d.entree : null;
  const all = useSave(api.inventories.restOk);
  const reopen = useSave(api.inventories.reopen);
  const [signing, setSigning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [view, setView] = useState<{ key: string; i: number } | null>(null);
  const rooms = new Map((sheet?.rooms ?? []).map((r) => [r.key, r]));
  const done = rooms.size;
  const issues = (sheet?.rooms ?? []).filter((r) => r.state === "probleme");
  const cost = issues.reduce((a, r) => a + (r.costCents ?? 0), 0);
  const locked = closed || d.event.status === "option" || !!sheet?.signature;
  const mute = issues.find((r) => !r.note);

  if (d.event.status === "option" || (closed && !d.entree && !d.sortie))
    return <Section title="États des lieux"><p className="text-muted-foreground">{closed ? "Aucun état des lieux n'a été fait." : "Les états des lieux s'ouvrent une fois le devis signé."}</p></Section>;
  return (
    <Section
      title="États des lieux"
      className="overflow-clip"
      action={<Choice label="Moment de l'état des lieux" value={phase} onChange={(p) => address.replace({ etat: p })} options={[{ value: "entree", label: "Entrée" }, { value: "sortie", label: "Sortie" }]} />}
      flush
    >
      {phase === "sortie" && !d.entree?.signature && !sheet?.signature ? <p className="mx-5 mb-4 flex gap-2.5 rounded-lg bg-tone-amber-soft px-4 py-3 text-tone-amber"><TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />L&apos;état des lieux d&apos;entrée n&apos;est pas signé : une retenue sera plus difficile à justifier.</p> : null}
      {sheet?.signature ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t bg-tone-green-soft/50 px-5 py-4">
          <LockIcon aria-hidden className="size-5 text-tone-green" />
          <p className="min-w-0 flex-1 basis-48"><span className="block font-medium">Signé par {sheet.signature.name}</span><span className="text-muted-foreground">{momentLabel(sheet.signature.at, d.today)}{issues.length ? `, ${issues.length} problème${issues.length > 1 ? "s" : ""} signalé${issues.length > 1 ? "s" : ""}` : ", tout est conforme"}</span></p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {sheet.drawing?.url ? <img src={sheet.drawing.url} alt={`Signature de ${sheet.signature.name}`} className="h-12 w-auto max-w-40 rounded-md bg-white object-contain px-2 ring-1 ring-border" /> : null}
          {closed || d.event.caution.status === "rendue" ? null : <Button variant="ghost" onClick={() => setAsking(true)}>Corriger</Button>}
        </div>
      ) : null}
      <ol className="@container divide-y border-t">
        {ROOMS.map((r) => (
          <RoomRow key={`${phase}${r.key}`} def={r} phase={phase} room={rooms.get(r.key) ?? null} before={other?.rooms.find((x) => x.key === r.key) ?? null} locked={locked} onPhoto={(i) => setView({ key: r.key, i })} />
        ))}
      </ol>
      {locked ? null : (
        <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-b-xl border-t bg-card px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p aria-live="polite" className="text-muted-foreground">{done < ROOMS.length ? `${done} pièce${done > 1 ? "s" : ""} sur ${ROOMS.length}` : mute ? `À décrire : ${ROOMS.find((r) => r.key === mute.key)?.name}` : issues.length ? `${issues.length} problème${issues.length > 1 ? "s" : ""}${cost ? `, ${formatCents(cost)}` : ""}` : "Tout est conforme"}</p>
          {done < ROOMS.length ? (
            <ActionButton size="lg" variant={done ? "outline" : "default"} className="h-11" pending={all.pending} onClick={() => void all.run({ eventId: d.event._id, phase }, "Pièces marquées conformes.")}>{done ? "Le reste est conforme" : "Tout est conforme"}</ActionButton>
          ) : (
            <Button size="lg" className="h-11" disabled={!!mute} onClick={() => setSigning(true)}>Faire signer</Button>
          )}
        </div>
      )}
      {signing && sheet ? <SignDialog phase={phase} sheet={sheet} onClose={() => setSigning(false)} /> : null}
      <Confirm open={asking} onOpenChange={setAsking} title={`Corriger l'état des lieux ${phase === "entree" ? "d'entrée" : "de sortie"} ?`} text="La signature est retirée. Il faudra faire signer de nouveau." confirm="Retirer la signature" onConfirm={() => void reopen.run({ eventId: d.event._id, phase }, "État des lieux rouvert.")} />
      {view ? <Photos roomKey={view.key} start={view.i} phase={phase} locked={locked} onClose={() => setView(null)} /> : null}
    </Section>
  );
}

function RoomRow({ def, phase, room, before, locked, onPhoto }: { def: (typeof ROOMS)[number]; phase: Phase; room: Room | null; before: Room | null; locked: boolean; onPhoto: (i: number) => void }) {
  const ids = useId();
  const { d } = useDossier();
  const state = useSave(api.inventories.setRoom);
  const text = useSave(api.inventories.setRoom);
  const add = useSave(api.inventories.addPhoto);
  const file = useFile();
  const [wanted, setWanted] = useState<Room["state"] | null>(null);
  const [note, setNote] = useState(room?.note ?? "");
  const [cents, setCents] = useState(room?.costCents);
  const shown = state.pending && wanted ? wanted : room?.state;
  const base = { eventId: d.event._id, phase, key: def.key };
  const mark = (s: Room["state"]) => {
    setWanted(s);
    void state.run({ ...base, state: s });
  };
  const { run } = text;
  const dirty = shown === "probleme" && !locked && (note.trim() !== (room?.note ?? "") || (phase === "sortie" && (cents ?? 0) !== (room?.costCents ?? 0)));
  const save = () => dirty && void run({ ...base, state: "probleme", note, costCents: phase === "sortie" ? (cents ?? 0) : undefined });
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  // Enregistré une seconde après la dernière frappe, et en quittant la page : rien ne se perd si le téléphone se verrouille.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => latest.current(), 1000);
    return () => clearTimeout(t);
  }, [dirty, note, cents]);
  useEffect(() => () => { latest.current(); }, []);
  const photo = async (f: File) => {
    const sent = await file.upload(f);
    if (sent) await add.run({ ...base, ...sent });
  };
  const option = "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg px-4 font-medium @max-[36rem]:px-2 ring-1 ring-input transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/60 @min-[36rem]:flex-none";
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-44">
          <h3 className="font-semibold">{def.name}</h3>
          <p className="text-muted-foreground">{def.hint}</p>
        </div>
        {locked ? (
          room ? <StatusBadge {...(room.state === "ok" ? { label: "Conforme", tone: "success" } : { label: "Problème", tone: "danger" })} /> : <span className="text-muted-foreground">Pas vérifiée</span>
        ) : (
          <div className="flex flex-wrap gap-2 @max-[36rem]:w-full">
            <FileButton accept="image/*" capture="environment" icon={CameraIcon} variant="ghost" className="h-12 @max-[36rem]:order-last @max-[36rem]:px-3.5 @max-[36rem]:ring-1 @max-[36rem]:ring-input" pending={file.pending || add.pending} onFile={(f) => void photo(f)} aria-label={`Prendre une photo : ${def.name}`}><span className="@max-[36rem]:hidden">Photo</span></FileButton>
            <div role="group" aria-label={`État : ${def.name}`} className="flex flex-1 flex-wrap gap-2">
            <button type="button" aria-pressed={shown === "ok"} onClick={() => mark("ok")} className={cn(option, shown === "ok" ? "bg-tone-green-soft text-tone-green ring-tone-green/50" : "hover:bg-muted")}><CheckIcon aria-hidden className="size-4" />Conforme</button>
            <button type="button" aria-pressed={shown === "probleme"} onClick={() => mark("probleme")} className={cn(option, shown === "probleme" ? "bg-tone-copper-soft text-tone-copper ring-tone-copper/50" : "hover:bg-muted")}><TriangleAlertIcon aria-hidden className="size-4" />Problème</button>
            </div>
          </div>
        )}
      </div>
      {before?.state === "probleme" ? <p className="mt-2.5 rounded-lg bg-muted px-3.5 py-2"><span className="font-medium">Déjà noté à l&apos;entrée :</span> {before.note}</p> : null}
      {shown === "probleme" ? (
        locked ? (
          <p className="mt-2 max-w-prose break-words whitespace-pre-wrap">{room?.note}{room?.costCents ? <span className="font-medium"> ({formatCents(room.costCents)})</span> : null}</p>
        ) : (
          <div className={cn("mt-4 grid gap-4", phase === "sortie" && "@min-[36rem]:grid-cols-[minmax(0,1fr)_11rem]")}>
            <Field><FieldLabel htmlFor={`${ids}-n`}>Ce que vous constatez</FieldLabel><Textarea id={`${ids}-n`} value={note} onChange={(e) => setNote(e.target.value)} onBlur={save} rows={2} maxLength={500} placeholder="Rayure sur le sol, près de l'entrée" /></Field>
            {phase === "sortie" ? <Field><FieldLabel htmlFor={`${ids}-c`}>Coût estimé</FieldLabel><MoneyInput id={`${ids}-c`} cents={cents} onCents={setCents} /></Field> : null}
          </div>
        )
      ) : null}
      {room?.photos.length || before?.photos.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          {(room?.photos ?? []).map((p, i) => <Thumb key={p._id} photo={p} label={`${def.name}, photo ${i + 1}`} onClick={() => onPhoto(i)} />)}
          {before?.photos.length && !room?.photos.length ? <Button variant="ghost" className="h-11" onClick={() => onPhoto(0)}>{before.photos.length > 1 ? `Voir les ${before.photos.length} photos d'entrée` : "Voir la photo d'entrée"}</Button> : null}
        </div>
      ) : null}
    </li>
  );
}

const Thumb = ({ photo, label, onClick }: { photo: Photo; label: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label={`Agrandir : ${label}`} className="size-16 overflow-hidden rounded-lg bg-muted ring-1 ring-border outline-none focus-visible:ring-3 focus-visible:ring-ring/60">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {photo.url ? <img src={photo.url} alt="" loading="lazy" className="size-full object-cover" /> : null}
  </button>
);

/** Photos d'une pièce. À la sortie, l'entrée et la sortie se regardent côte à côte. */
function Photos({ roomKey, start, phase, locked, onClose }: { roomKey: string; start: number; phase: Phase; locked: boolean; onClose: () => void }) {
  const { d } = useDossier();
  const remove = useSave(api.inventories.removePhoto);
  const photos = (p: Phase) => d[p]?.rooms.find((r) => r.key === roomKey)?.photos ?? [];
  const sides = (phase === "sortie" ? (["entree", "sortie"] as const) : (["entree"] as const)).map((p) => ({ phase: p, list: photos(p) }));
  const name = ROOMS.find((r) => r.key === roomKey)?.name ?? "Pièce";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={phase === "sortie" ? "sm:max-w-5xl" : "sm:max-w-2xl"}>
        <DialogHeader><DialogTitle>{name}</DialogTitle><DialogDescription>{phase === "sortie" ? "L'entrée et la sortie, côte à côte." : "Photos prises à l'entrée."}</DialogDescription></DialogHeader>
        <div className={cn("grid gap-5", phase === "sortie" && "sm:grid-cols-2")}>
          {sides.map((s) => (
            <Side key={s.phase} title={PHASE[s.phase]} list={s.list} start={s.phase === phase ? start : 0} onRemove={locked || s.phase !== phase ? undefined : (p) => void remove.run({ eventId: d.event._id, phase, key: roomKey, fileId: p._id }, "Photo supprimée.")} pending={remove.pending} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
function Side({ title, list, start, onRemove, pending }: { title: string; list: Photo[]; start: number; onRemove?: (p: Photo) => void; pending: boolean }) {
  const [at, setAt] = useState(start);
  const i = Math.min(at, list.length - 1);
  const p = list[i];
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="font-medium">{title}</h3>
      {p ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url ?? ""} alt={`${title}, photo ${i + 1} sur ${list.length}`} className="max-h-[55dvh] w-full rounded-lg bg-muted object-contain" />
          <div className="flex min-h-10 items-center justify-between gap-2">
            <span className="tnum text-muted-foreground">{i + 1} sur {list.length}</span>
            <span className="flex gap-1">
              {list.length > 1 ? <><Button variant="ghost" size="icon" aria-label="Photo précédente" disabled={i === 0} onClick={() => setAt(i - 1)}><ChevronLeftIcon /></Button><Button variant="ghost" size="icon" aria-label="Photo suivante" disabled={i === list.length - 1} onClick={() => setAt(i + 1)}><ChevronRightIcon /></Button></> : null}
              {onRemove ? <ActionButton variant="ghost" icon={Trash2Icon} pending={pending} onClick={() => onRemove(p)}>Supprimer</ActionButton> : null}
            </span>
          </div>
        </>
      ) : <p className="grid min-h-32 place-items-center rounded-lg bg-muted px-4 text-muted-foreground">Aucune photo</p>}
    </section>
  );
}

function SignDialog({ phase, sheet, onClose }: { phase: Phase; sheet: Sheet; onClose: () => void }) {
  const ids = useId();
  const { d } = useDossier();
  const sign = useSave(api.inventories.sign);
  const file = useFile();
  const pad = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [name, setName] = useState(d.client?.contactName ?? d.client?.name ?? "");
  const [tried, setTried] = useState(false);
  const issues = sheet.rooms.filter((r) => r.state === "probleme");
  const bad = name.trim().length < 2;
  const submit = async () => {
    setTried(true);
    if (bad) return;
    let drawing;
    if (drawn && pad.current) {
      const blob = await new Promise<Blob | null>((ok) => pad.current!.toBlob(ok, "image/png"));
      const sent = blob ? await file.upload(new File([blob], "signature.png", { type: "image/png" })) : null;
      if (!sent) return;
      drawing = sent.storageId;
    }
    if ((await sign.run({ eventId: d.event._id, phase, name, drawing }, "État des lieux signé.")) !== undefined) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>État des lieux {phase === "entree" ? "d'entrée" : "de sortie"}</DialogTitle>
          <DialogDescription>{d.event.name}, le {longDay(d.event.date)}. Passez l&apos;appareil à votre client.</DialogDescription>
        </DialogHeader>
        {issues.length ? (
          <ul className="flex max-h-44 flex-col gap-2 overflow-y-auto rounded-lg bg-muted px-4 py-3">
            {issues.map((r) => <li key={r.key} className="break-words"><span className="font-medium">{ROOMS.find((x) => x.key === r.key)?.name} :</span> {r.note}{r.costCents ? ` (${formatCents(r.costCents)})` : ""}</li>)}
          </ul>
        ) : <p className="flex items-center gap-2.5 rounded-lg bg-tone-green-soft px-4 py-3 text-tone-green"><CheckIcon aria-hidden className="size-4" />Les {ROOMS.length} pièces sont conformes.</p>}
        <form id={ids} noValidate onSubmit={(e) => { e.preventDefault(); if (!sign.pending && !file.pending) void submit(); }} className="flex flex-col gap-4">
          <Field data-invalid={tried && bad}>
            <FieldLabel htmlFor={`${ids}-n`}>Nom de la personne qui signe</FieldLabel>
            <Input id={`${ids}-n`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" aria-invalid={tried && bad} className="h-11" />
            {tried && bad ? <FieldError>Indiquez le nom de la personne qui signe.</FieldError> : null}
          </Field>
          <SignaturePad ref={pad} drawn={drawn} onDrawn={setDrawn} />
        </form>
        <DialogFooter>
          <Button variant="outline" className="h-11" onClick={onClose}>Revenir</Button>
          <ActionButton type="submit" form={ids} className="h-11" pending={sign.pending || file.pending}>Signer</ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Signature au doigt, au stylet ou à la souris. Facultative : le nom suffit à qui ne peut pas tracer. */
function SignaturePad({ ref, drawn, onDrawn }: { ref: React.RefObject<HTMLCanvasElement | null>; drawn: boolean; onDrawn: (d: boolean) => void }) {
  const last = useRef<[number, number] | null>(null);
  const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const b = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - b.left) * e.currentTarget.width) / b.width, ((e.clientY - b.top) * e.currentTarget.height) / b.height];
  };
  const clear = () => {
    const c = ref.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    onDrawn(false);
  };
  return (
    <div>
      <div className="mb-1 flex min-h-10 items-center justify-between"><span className="font-medium">Signature</span>{drawn ? <Button type="button" variant="ghost" onClick={clear}><EraserIcon data-icon="inline-start" />Effacer</Button> : null}</div>
      <div className="relative">
        <canvas
          ref={ref}
          width={1000}
          height={320}
          role="img"
          aria-label="Zone de signature, au doigt ou à la souris"
          className="block aspect-[1000/320] w-full touch-none rounded-lg bg-white ring-1 ring-input"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = point(e); }}
          onPointerMove={(e) => {
            const from = last.current;
            const g = e.currentTarget.getContext("2d");
            if (!from || !g) return;
            const to = point(e);
            g.lineWidth = 5;
            g.lineCap = "round";
            g.strokeStyle = "#1b2433";
            g.beginPath();
            g.moveTo(...from);
            g.lineTo(...to);
            g.stroke();
            last.current = to;
            if (!drawn) onDrawn(true);
          }}
          onPointerUp={() => { last.current = null; }}
          onPointerCancel={() => { last.current = null; }}
        />
        {drawn ? null : <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-neutral-500">Signez ici avec le doigt</span>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ assurance et caution

function Insurance() {
  const { d, closed, open } = useDossier();
  const ask = useSave(api.dossier.askInsurance);
  const set = useSave(api.dossier.setInsurance);
  const file = useFile();
  const s = d.event.insurance.status;
  const id = d.event._id;
  const request = async () => {
    const r = await ask.run({ id }, "Demande enregistrée.");
    if (!r) return;
    if (r.sent) toast.success(`Demande envoyée à ${d.client?.name}.`);
    else open({ kind: "message", text: r.text });
  };
  const receive = async (f: File) => {
    const sent = await file.upload(f);
    if (sent) await set.run({ id, status: "verifiee", file: sent }, "Attestation rangée et vérifiée.");
  };
  return (
    <Section title="Assurance du client" action={<StatusBadge {...INSURANCE_STATUS[s]} />}>
      {d.insuranceFile ? <div className="flex flex-col gap-1"><FileLink file={d.insuranceFile}>{d.insuranceFile.name}</FileLink><span className="text-muted-foreground">Reçue {momentLabel(d.insuranceFile.at, d.today).toLowerCase()}</span></div> : <p className="text-muted-foreground">{s === "verifiee" ? "Vérifiée, sans fichier dans le dossier." : "L'attestation de responsabilité civile se vérifie avant la remise des clés."}</p>}
      {closed ? null : (
        <div className="mt-4 flex flex-wrap gap-2">
          {s === "deposee" ? (
            <>
              <ActionButton icon={ShieldCheckIcon} pending={set.pending} onClick={() => void set.run({ id, status: "verifiee" }, "Attestation vérifiée.")}>Elle est valable</ActionButton>
              <ActionButton variant="outline" pending={set.pending} onClick={() => void set.run({ id, status: "attendue" }, "Attestation écartée. Demandez-en une autre au client.")}>Elle ne convient pas</ActionButton>
            </>
          ) : s === "verifiee" ? (
            <ActionButton variant="ghost" className="-ml-2.5" pending={set.pending} onClick={() => void set.run({ id, status: "attendue" }, "Attestation à redemander.")}>Demander une nouvelle attestation</ActionButton>
          ) : (
            <>
              <ActionButton variant={s === "attendue" ? "default" : "outline"} pending={ask.pending} onClick={() => void request()}>{s === "demandee" ? "Redemander" : "Demander au client"}</ActionButton>
              <FileButton pending={file.pending || set.pending} onFile={(f) => void receive(f)}>Je l&apos;ai reçue</FileButton>
            </>
          )}
        </div>
      )}
    </Section>
  );
}

function Caution() {
  const { d, closed, admin, open } = useDossier();
  const undo = useSave(api.dossier.reopenCaution);
  const [asking, setAsking] = useState(false);
  const c = d.event.caution;
  const date = (x?: string) => (x ? capital(longDay(x)) : "");
  const canFix = !d.event.review && c.status !== "attendue";
  return (
    <Section title="Caution" action={<StatusBadge {...DEPOSIT_STATUS[c.status]} />}>
      <p className="text-2xl font-semibold tracking-tight"><Money cents={c.cents} /></p>
      <Facts
        className="mt-3"
        items={[
          ...(c.receivedOn ? [{ label: "Reçue", value: `${date(c.receivedOn)}${c.method ? `, ${PAY_METHODS[c.method].toLowerCase()}` : ""}` }] : []),
          ...(c.returnedOn ? [{ label: "Rendue", value: date(c.returnedOn) }] : []),
          ...(c.keptCents ? [{ label: "Retenue", value: <Money cents={c.keptCents} /> }] : []),
          ...(c.keptReason ? [{ label: "Raison", value: <span className="break-words whitespace-pre-wrap">{c.keptReason}</span> }] : []),
        ]}
      />
      {d.event.status === "option" ? <p className="text-muted-foreground">Elle se reçoit une fois le devis signé.</p> : null}
      {c.status === "recue" && d.suggestedKeepCents > 0 ? <p className="mt-3 rounded-lg bg-tone-amber-soft px-4 py-3 text-tone-amber">Retenue proposée d&apos;après l&apos;état des lieux : {formatCents(d.suggestedKeepCents)}.</p> : null}
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
        {d.event.status === "option" || (closed && c.status !== "recue") ? null : c.status === "attendue" ? <Button onClick={() => open({ kind: "caution_recevoir" })}>Enregistrer la réception</Button> : c.status === "recue" && !d.event.review ? <Button variant={closed || d.event.status === "termine" ? "default" : "outline"} onClick={() => open({ kind: "caution_rendre" })}>Rendre la caution</Button> : null}
        {canFix ? <Button variant="ghost" onClick={() => setAsking(true)}>Corriger</Button> : null}
      </div>
      {d.event.review && !closed ? <p className="mt-3 text-muted-foreground">Le bilan est conclu.{admin ? <> <Link className="font-medium text-primary underline-offset-4 hover:underline" href="?onglet=finances">Voir les finances</Link></> : null}</p> : null}
      <Confirm open={asking} onOpenChange={setAsking} title="Corriger la caution ?" text={c.status === "rendue" ? "Elle repasse à « Reçue ». La retenue et la date de retour sont effacées." : "Elle repasse à « À recevoir ». La date et le moyen sont effacés."} confirm="Corriger" onConfirm={() => void undo.run({ id: d.event._id }, "Caution corrigée.")} />
    </Section>
  );
}
