"use client";

import { useId, useState } from "react";
import { useQuery } from "convex/react";
import { ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ActionButton, matches } from "@/components/kit";
import { useSave } from "@/lib/save";
import { cn } from "@/lib/utils";
import { isEmail, phoneKey } from "@shared/contact";
import { ClientFields, EMPTY_CLIENT, SimilarClient, clientErrors, useSimilar, type ClientDraft } from "./client-form";

/** Choisir un client, ou le créer sur place. `onChange` reçoit l'identifiant du client choisi ou créé. */
export function ClientPicker({ value, onChange, id, invalid, disabled }: { value: Id<"clients"> | undefined; onChange: (id: Id<"clients">) => void; id?: string; invalid?: boolean; disabled?: boolean }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [creating, setCreating] = useState<ClientDraft | null>(null);
  // un client archivé déjà choisi reste affiché ; sinon la liste ne se recharge pas à chaque choix
  const [keep, setKeep] = useState(value);
  const clients = useQuery(api.clients.choices, { keep });
  const chosen = clients?.find((c) => c._id === value);
  if (clients && value && !chosen && keep !== value) setKeep(value);
  const change = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setTerm("");
      setCreating(null);
    }
  };
  const choose = (c: Id<"clients">) => {
    onChange(c);
    change(false);
  };
  // ce qui est déjà tapé dans la recherche sert de point de départ
  const start = () => {
    const t = term.trim();
    setCreating({ ...EMPTY_CLIENT, ...(isEmail(t) ? { email: t } : phoneKey(t) && /^[\d\s+().-]+$/.test(t) ? { phone: t } : { name: t }) });
  };
  const shown = (clients ?? []).filter((c) => matches(term, c.name, c.contactName, c.email, c.phone, c.phone?.replace(/\s/g, "")));
  return (
    <Popover open={open} onOpenChange={change} modal>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-invalid={invalid || undefined} disabled={disabled} className="w-full justify-between border-input font-normal">
          <span className={cn("truncate", !chosen && "text-muted-foreground")}>{chosen?.name ?? (value && clients === undefined ? "Chargement" : "Choisir un client")}</span>
          <ChevronsUpDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent id={listId} align="start" className={cn("max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) min-w-80 overflow-y-auto", !creating && "p-0")} aria-label={creating ? "Nouveau client" : "Choisir un client"}>
        {creating ? (
          <QuickClient initial={creating} onBack={() => setCreating(null)} onDone={choose} />
        ) : (
          <Command shouldFilter={false} className="**:data-[slot=input-group]:h-10!">
            <CommandInput value={term} onValueChange={setTerm} placeholder="Nom, téléphone ou e-mail" aria-label="Chercher un client" />
            <CommandList>
              {clients && !shown.length ? <CommandEmpty>{term.trim() ? "Aucun client ne correspond." : "Aucun client pour le moment."}</CommandEmpty> : null}
              {shown.length ? (
                <CommandGroup>
                  {shown.slice(0, 50).map((c) => (
                    <CommandItem key={c._id} value={c._id} data-checked={c._id === value} onSelect={() => choose(c._id)} className="min-h-10">
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{c.name}</span>
                        <span className="truncate text-xs text-muted-foreground">{[c.contactName, c.phone ?? c.email].filter(Boolean).join(", ") || "Sans coordonnées"}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              <CommandGroup className="border-t">
                <CommandItem value="nouveau" onSelect={start} className="min-h-10 font-medium text-primary">
                  <PlusIcon />
                  <span className="truncate">{term.trim() ? `Créer « ${term.trim()} »` : "Nouveau client"}</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Sans balise `form` : ce bloc vit souvent à l'intérieur d'un autre formulaire, qu'il ne doit pas envoyer. */
function QuickClient({ initial, onBack, onDone }: { initial: ClientDraft; onBack: () => void; onDone: (id: Id<"clients">) => void }) {
  const prefix = useId();
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const create = useSave(api.clients.create);
  const similar = useSimilar(draft);
  const errors = clientErrors(draft);
  const submit = async () => {
    setTried(true);
    if (Object.keys(errors).length || create.pending) return;
    const id = await create.run({ ...draft, anyway: !!similar }, "Client créé.");
    if (id) onDone(id);
  };
  return (
    <div
      className="flex flex-col gap-4 p-2"
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        void submit();
      }}
    >
      <p className="font-medium">Nouveau client</p>
      <ClientFields quick focus prefix={prefix} draft={draft} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} errors={tried ? errors : {}} />
      {similar ? <SimilarClient found={similar} onUse={onDone} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onBack}>Revenir</Button>
        <ActionButton pending={create.pending} onClick={() => void submit()}>{similar ? "Créer quand même" : "Créer le client"}</ActionButton>
      </div>
    </div>
  );
}
