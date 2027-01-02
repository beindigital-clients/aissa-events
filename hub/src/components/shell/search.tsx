"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { BoxesIcon, CalendarDaysIcon, ContactIcon, FileTextIcon, InboxIcon, ReceiptIcon, UsersIcon, type LucideIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Found } from "@convex/nav";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { isDay, shortDay } from "@shared/dates";
import { navFor } from "./nav";
import { matches } from "@/components/kit";
import { isSearchShortcut } from "@/lib/keyboard-shortcuts";

const ICON: Record<Found["kind"], LucideIcon> = { Client: UsersIcon, Demande: InboxIcon, Événement: CalendarDaysIcon, Devis: FileTextIcon, Facture: ReceiptIcon, Prestation: BoxesIcon, Prestataire: ContactIcon };

/** Recherche générale : tout le hub, ouverte par le bouton du haut ou Ctrl/Cmd + K. */
export function SearchDialog({ admin, open, onOpenChange }: { admin: boolean; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(term.trim()), 180);
    return () => clearTimeout(timer);
  }, [term]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchShortcut(e)) return;
      e.preventDefault();
      onOpenChange(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange]);
  const found = useQuery(api.nav.search, open && asked ? { term: asked } : "skip");
  const pages = navFor(admin).flatMap((g) => g.items).filter((n) => matches(term, n.label));
  const change = (o: boolean) => {
    if (!o) setTerm("");
    onOpenChange(o);
  };
  const go = (href: string) => {
    change(false);
    router.push(href);
  };
  return (
    <CommandDialog open={open} onOpenChange={change} title="Rechercher" description="Un client, un événement, un devis, une prestation">
      <Command shouldFilter={false}>
        <CommandInput value={term} onValueChange={setTerm} placeholder="Un client, un événement, un numéro de devis" />
        <CommandList>
          <CommandEmpty>{asked && found === undefined ? "Recherche en cours" : "Aucun résultat."}</CommandEmpty>
          {found?.length ? (
            <CommandGroup heading="Résultats">
              {found.map((f) => {
                const Icon = ICON[f.kind];
                return (
                  <CommandItem key={f.href} value={f.href} onSelect={() => go(f.href)}>
                    <Icon />
                    <span className="truncate">{f.label}</span>
                    <span className="truncate text-muted-foreground">{isDay(f.detail) ? shortDay(f.detail) : f.detail}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{f.kind}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}
          {pages.length ? (
            <CommandGroup heading="Rubriques">
              {pages.map((p) => (
                <CommandItem key={p.href} value={`page:${p.href}`} onSelect={() => go(p.href)}>
                  <p.icon />
                  {p.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
