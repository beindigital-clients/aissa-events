import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/kit";
import { photoOf } from "@/features/portal/photos";
import { capital, daysBetween, frenchTime, longDay, shortDay } from "@shared/dates";
import type { HomeData } from "./home";

type Ev = HomeData["next"][number];
const left = (date: string, day: string): string => { const n = daysBetween(day, date); return n === 0 ? "Aujourd'hui" : n === 1 ? "Demain" : `J-${n}`; };
const prepared = (e: Ev): string => (e.steps ? `Préparation : ${e.done} ${e.done > 1 ? "étapes" : "étape"} sur ${e.steps}` : "Préparation à organiser");

export function NextEvents({ events, day }: { events: Ev[]; day: string }) {
  const main = events.find((e) => e.kind === "evenement" && !e.option);
  const others = events.filter((e) => e !== main).slice(0, 4);
  if (!events.length)
    return (
      <Section title="Prochains événements">
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted-foreground">Aucun événement prévu. Une date apparaît ici dès qu&apos;un devis est envoyé.</p>
          <Button asChild variant="outline"><Link href="/devis/nouveau">Préparer un devis</Link></Button>
        </div>
      </Section>
    );
  return (
    <div className="flex flex-col gap-6">
      {main ? <Hero e={main} day={day} /> : null}
      {others.length ? (
        <Section title={main ? "Ensuite" : "Prochains rendez-vous"} action={<Button asChild variant="ghost" size="sm" className="h-10"><Link href="/evenements">Calendrier</Link></Button>} flush>
          <ul className="divide-y border-t">
            {others.map((e) => (
              <li key={e._id} className="relative flex flex-col gap-2 px-5 py-3.5 has-[a:hover]:bg-muted/50">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <Link href={`/evenements/${e._id}`} className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">{e.name}</Link>
                    <p className="text-muted-foreground">{capital(shortDay(e.date, day))}{e.startTime ? `, ${frenchTime(e.startTime)}` : ""}{e.kind === "visite" ? "" : `, ${e.guests} invités`}</p>
                  </div>
                  {e.option ? <Badge variant="warning">En option</Badge> : <span className="tnum whitespace-nowrap text-muted-foreground">{left(e.date, day)}</span>}
                </div>
                {e.steps && !e.option ? <Progress value={(e.done / e.steps) * 100} aria-label={`${e.name}. ${prepared(e)}`} /> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}

function Hero({ e, day }: { e: Ev; day: string }) {
  const photo = photoOf(e.type);
  return (
    <Link href={`/evenements/${e._id}`} className="group flex flex-col overflow-hidden rounded-xl bg-chrome text-sidebar-accent-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <span className="relative block h-48 overflow-hidden">
        <Image src={photo.src} alt="" fill sizes="(min-width: 1024px) 30vw, 100vw" loading="eager" className="object-cover transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none" style={{ objectPosition: photo.position }} />
      </span>
      <span className="flex flex-col gap-4 p-5">
        <span className="flex items-start justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-sidebar-foreground">Prochain événement</span>
            <span className="block font-serif text-xl leading-snug text-balance">{e.name}</span>
            <span className="block text-sidebar-foreground">{capital(longDay(e.date, false))}, {e.guests} invités</span>
          </span>
          <span className="tnum text-lg font-medium whitespace-nowrap text-sidebar-primary">{left(e.date, day)}</span>
        </span>
        <span className="flex flex-col gap-2">
          <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-sidebar-accent"><span className="block h-full rounded-full bg-sidebar-primary" style={{ width: `${e.steps ? (e.done / e.steps) * 100 : 0}%` }} /></span>
          <span className="text-sidebar-foreground">{prepared(e)}</span>
        </span>
      </span>
    </Link>
  );
}
