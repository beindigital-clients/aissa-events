"use client";

/**
 * L'espace client. La mise en page suit la largeur du cadre (`@container`), pas celle de la fenêtre : l'aperçu « téléphone » du hub est fidèle.
 * `PortalPage` : la page du lien secret. `PortalPreview` : la même chose dans un écran du hub, en lecture seule, brouillon
 * compris ; rien n'y est compté ni enregistré.
 */
import "./portal.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { CheckIcon, WifiOffIcon } from "lucide-react";
import { useConvex, useQueries } from "convex/react";
import { api } from "@convex/_generated/api";
import type { PortalResult, PortalView } from "@convex/portal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/lib/auth-client";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { ContactLinks } from "./ask";
import { SignedSpace } from "./dossier";
import { PortalContext, useOnline } from "./gesture";
import { countdown, isOver, isSigned, progress, whenText, whereText } from "./model";
import { Block } from "./parts";
import { photoOf } from "./photos";
import { Proposal } from "./proposal";

export function PortalPage({ token }: { token: string }) {
  const { session, ready } = useSession();
  const apercu = useSearchParams().get("apercu") === "1";
  return (
    <div data-espace="page" className="@container">
      {ready ? <Space token={token} readOnly={apercu} asTeam={apercu && session !== null} /> : <Loading />}
      <noscript><p className="p-6 text-center">Votre navigateur ne peut pas afficher cette page. Ouvrez-la sur un autre appareil, ou écrivez à Aïssa Events.</p></noscript>
    </div>
  );
}

/** Ce que voit le client, dans un écran du hub. Le cadre (ordinateur, téléphone) appartient à l'appelant. */
export const PortalPreview = ({ token, className }: { token: string; className?: string }) => (
  <div data-espace="apercu" className={cn("@container overflow-clip", className)}>
    <Space token={token} readOnly asTeam framed />
  </div>
);

function Space({ token, readOnly, asTeam, framed }: { token: string; readOnly: boolean; asTeam: boolean; framed?: boolean }) {
  // `useQueries` rend l'erreur au lieu de la lever : une session expirée retombe sur la lecture publique
  const all = useQueries(useMemo(() => ({ open: { query: api.portal.view, args: { token } }, ...(asTeam ? { team: { query: api.portal.preview, args: { token } } } : {}) }), [token, asTeam])) as Record<string, PortalResult | Error | undefined>;
  const data = asTeam && !(all.team instanceof Error) ? all.team : all.open;
  const ctx = useMemo(() => ({ token, readOnly }), [token, readOnly]);
  const convex = useConvex();
  const shown = data !== undefined && !(data instanceof Error) && data.state === "ok";
  useEffect(() => {
    if (!shown || readOnly) return;
    // une page préparée en arrière-plan n'est pas une lecture
    const count = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", count);
      convex.mutation(api.portal.opened, { token }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", count);
    count();
    return () => document.removeEventListener("visibilitychange", count);
  }, [shown, readOnly, convex, token]);

  if (data === undefined) return <Loading />;
  if (data instanceof Error) return <Plain title="Cette page ne s'affiche pas pour le moment."><p>Vérifiez votre connexion internet, puis réessayez.</p><Button className="h-auto min-h-12 py-1.5 whitespace-normal rounded-full px-7 text-base" onClick={() => window.location.reload()}>Réessayer</Button></Plain>;
  if (data.state !== "ok")
    return (
      <Plain title={data.state === "inconnu" ? "Ce lien n'est plus valable." : "Votre proposition est en préparation."}>
        <p>{data.state === "inconnu" ? `Vérifiez que l'adresse est complète, ou demandez un nouveau lien à ${data.contact.ownerName}.` : `${data.contact.ownerName} y met la dernière main. Elle s'affichera ici dès qu'elle est prête.`}</p>
        <ContactLinks contact={data.contact} />
      </Plain>
    );
  return (
    <PortalContext.Provider value={ctx}>
      {readOnly && !framed ? <p role="status" className="bg-primary px-5 py-2.5 text-center text-primary-foreground">Aperçu de l&apos;espace client. Rien n&apos;est compté ni enregistré.</p> : null}
      <Opened v={data} live={!framed} />
    </PortalContext.Provider>
  );
}

function Opened({ v, live }: { v: PortalView; live: boolean }) {
  const today = useToday();
  const signed = isSigned(v);
  const e = signed ? v.event : { name: v.quote.eventName, type: v.quote.eventType, date: v.quote.eventDate, startTime: v.quote.startTime, endTime: v.quote.endTime, guests: v.quote.guests, venue: v.quote.venue, venueAddress: v.quote.venueAddress };
  const photo = photoOf(e.type);
  const cancelled = (signed && v.event.status === "annule") || v.quote.status === "refuse" || v.quote.status === "annule";
  const soon = signed && !cancelled && !isOver(v, today) ? countdown(e.date, today) : "";

  // après la signature, la page change du tout au tout : on remonte, et le lecteur d'écran annonce la suite
  const [before] = useState(signed);
  const justSigned = signed && !before;
  useEffect(() => {
    if (!justSigned) return;
    window.scrollTo({ top: 0 });
    document.querySelector<HTMLElement>("[data-main]")?.focus({ preventScroll: true });
  }, [justSigned]);

  return (
    <>
      {live ? <Offline /> : null}
      <header className="relative isolate grid overflow-hidden bg-chrome text-white @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="relative z-10 flex min-h-80 flex-col justify-between gap-16 px-5 py-6 @xl:px-8 @4xl:min-h-96 @4xl:py-10 @4xl:pr-12 @4xl:pl-[max(2rem,calc((100cqw-70rem)/2))]">
          <Logo />
          <div className="flex flex-col gap-3">
            <h1 className="font-serif text-4xl leading-[1.05] font-light tracking-tight text-balance wrap-anywhere @xl:text-5xl">{e.name}</h1>
            <p className="text-base text-white/90">{whenText(e)}</p>
            <p className="text-white/80">{whereText(e, v.contact.address)}{e.guests > 0 ? `, ${e.guests} invités` : ""}</p>
            {soon ? <p className="font-medium text-gold">{soon}</p> : null}
          </div>
        </div>
        <div className="absolute inset-0 @4xl:relative">
          <Image src={photo.src} alt="" fill preload sizes="(min-width: 64rem) 55vw, 100vw" className="object-cover" style={{ objectPosition: photo.position }} />
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-chrome from-15% via-chrome/65 to-chrome/35 @4xl:bg-linear-to-r @4xl:from-chrome @4xl:via-chrome/10 @4xl:to-transparent" />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[74rem] flex-col gap-6 px-4 py-6 @xl:gap-8 @xl:px-8 @xl:py-10">
        {cancelled ? null : <Progress v={v} />}
        {signed ? <SignedSpace v={v} justSigned={justSigned} /> : <Proposal v={v} />}
      </main>
      <footer className="mx-auto flex max-w-[74rem] flex-col gap-1 border-t px-5 py-8 text-muted-foreground @xl:mx-8 @4xl:mx-auto">
        <p>{v.contact.companyName}, {v.contact.address}</p>
        <p>Cette page est personnelle. Ne transmettez son adresse qu&apos;aux personnes de confiance.</p>
      </footer>
    </>
  );
}

function Progress({ v }: { v: PortalView }) {
  const list = progress(v, useToday());
  const now = list.findIndex((s) => !s.done);
  return (
    <ol aria-label="Étapes de votre réservation" className="grid grid-cols-4 gap-2 @xl:gap-4">
      {list.map((s, i) => (
        <li key={s.label} aria-current={i === now ? "step" : undefined} className={cn("flex flex-col gap-2 border-t-2 pt-2.5", s.done ? "border-primary" : i === now ? "border-gold" : "border-border")}>
          <span className={cn("flex items-center gap-1.5 text-xs @xl:text-sm", i === now ? "font-semibold whitespace-nowrap" : "text-muted-foreground @max-xs:sr-only")}>
            {s.done ? <CheckIcon aria-hidden className="size-3.5 shrink-0 hidden @xl:block" /> : null}
            {s.label}
            {s.done ? <span className="sr-only">, terminé</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

const Logo = () => <Image src="/logo.svg" alt="Aïssa Events" width={1162} height={356} unoptimized loading="eager" className="h-12 w-auto self-start brightness-0 invert @4xl:h-16" />;

/** Une page sans dossier : lien inconnu, brouillon, panne. */
const Plain = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <header className="bg-chrome px-5 py-8 @xl:px-8"><Logo /></header>
    <main className="mx-auto max-w-2xl px-4 py-10 @xl:px-8 @xl:py-16">
      <h1 className="sr-only">Espace client Aïssa Events</h1>
      <Block main title={title}><div className="flex flex-col items-start gap-5">{children}</div></Block>
    </main>
  </>
);

function Loading() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <header className="flex min-h-80 flex-col justify-between bg-chrome px-5 py-6 @xl:px-8 @4xl:min-h-96"><Logo /></header>
      <main className="mx-auto flex max-w-[74rem] flex-col gap-6 px-4 py-6 @xl:px-8 @xl:py-10">
        <p role="status" className={long ? undefined : "sr-only"}>{long ? "Le chargement prend plus de temps que prévu. Vérifiez votre connexion internet." : "Chargement de votre espace"}</p>
        {long ? <Button variant="outline" className="h-auto min-h-12 py-1.5 whitespace-normal self-start rounded-full px-7 text-base" onClick={() => window.location.reload()}>Réessayer</Button> : null}
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </main>
    </>
  );
}

function Offline() {
  return useOnline() ? null : (
    <p role="status" className="sticky top-0 z-30 flex items-center justify-center gap-2.5 bg-tone-amber-soft px-5 py-3 text-center text-tone-amber">
      <WifiOffIcon aria-hidden className="size-4 shrink-0" />
      Connexion internet perdue. La page se remet à jour dès son retour.
    </p>
  );
}
