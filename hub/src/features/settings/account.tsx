"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { LaptopIcon, SmartphoneIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ActionButton, Rows, Section } from "@/components/kit";
import { useSave } from "@/lib/save";
import { momentLabel } from "@shared/dates";
import { deviceLabel } from "@shared/identity";

export function Account() {
  const me = useQuery(api.auth.me, {});
  if (!me) return <Section flush><Rows n={3} /></Section>;
  return <><Identity me={me} /><Password email={me.email} /><Devices /></>;
}

function Identity({ me }: { me: { name: string; email: string; largeText: boolean } }) {
  const [name, setName] = useState(me.name);
  const save = useSave(api.auth.updateMe);
  const large = useSave(api.auth.updateMe);
  return (
    <Section title="Vous">
      <FieldGroup>
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (name.trim() && name !== me.name) void save.run({ name }, "Nom enregistré."); }}>
          <Field data-invalid={!name.trim() || undefined}>
            <FieldLabel htmlFor="moi-nom">Votre nom</FieldLabel>
            <div className="flex gap-2">
              <Input id="moi-nom" autoComplete="name" value={name} maxLength={80} aria-invalid={!name.trim() || undefined} onChange={(e) => setName(e.target.value)} />
              <ActionButton type="submit" variant="outline" pending={save.pending} disabled={!name.trim() || name === me.name}>Enregistrer</ActionButton>
            </div>
            {name.trim() ? <FieldDescription>Vous vous connectez avec {me.email}.</FieldDescription> : <FieldError>Indiquez votre nom.</FieldError>}
          </Field>
        </form>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="moi-texte">Agrandir le texte</FieldLabel>
            <FieldDescription>Sur tous vos appareils, pour vous seulement.</FieldDescription>
          </FieldContent>
          <Switch id="moi-texte" checked={me.largeText} disabled={large.pending} onCheckedChange={(largeText) => void large.run({ largeText })} />
        </Field>
      </FieldGroup>
    </Section>
  );
}

function Password({ email }: { email: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useSave(api.auth.changePassword);
  const submit = async () => {
    if (!current || !next) return setError("Indiquez votre mot de passe actuel, puis le nouveau.");
    const r = await save.run({ current, next });
    if (!r) return;
    setError(r.error);
    if (r.error) return;
    setCurrent("");
    setNext("");
    toast.success("Mot de passe changé. Vos autres appareils sont déconnectés.");
  };
  return (
    <Section title="Mot de passe">
      <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <FieldGroup>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="mdp-actuel">Mot de passe actuel</FieldLabel><Input id="mdp-actuel" type="password" autoComplete="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setError(null); }} /></Field>
            <Field><FieldLabel htmlFor="mdp-nouveau">Nouveau mot de passe</FieldLabel><Input id="mdp-nouveau" type="password" autoComplete="new-password" value={next} onChange={(e) => { setNext(e.target.value); setError(null); }} /></Field>
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
          <ActionButton type="submit" variant="outline" pending={save.pending} className="w-fit self-start">Changer le mot de passe</ActionButton>
        </FieldGroup>
      </form>
    </Section>
  );
}

function Devices() {
  const list = useQuery(api.auth.devices, {});
  const cut = useSave(api.auth.disconnect);
  const others = list?.filter((d) => !d.current).length ?? 0;
  return (
    <Section title="Appareils connectés" description="Un téléphone perdu ? Déconnectez-le d'ici." action={others > 1 ? <ActionButton variant="outline" pending={cut.pending} onClick={() => void cut.run({}, "Vos autres appareils sont déconnectés.")}>Déconnecter les autres</ActionButton> : undefined} flush>
      {list ? (
        <ul className="divide-y border-t">
          {list.map((d) => {
            const Icon = /Mobile|iPhone|Android/.test(d.device) ? SmartphoneIcon : LaptopIcon;
            return (
              <li key={d._id} className="flex items-center gap-4 px-5 py-3">
                <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1"><p className="font-medium">{deviceLabel(d.device)}</p>{d.current ? null : <p className="text-muted-foreground">Utilisé {momentLabel(d.lastUsedAt).toLowerCase()}</p>}</div>
                {d.current ? <Badge variant="success">Cet appareil</Badge> : <ActionButton variant="ghost" disabled={cut.pending} aria-label={`Déconnecter ${deviceLabel(d.device)}`} onClick={() => void cut.run({ id: d._id }, "Appareil déconnecté.")}>Déconnecter</ActionButton>}
              </li>
            );
          })}
        </ul>
      ) : <Rows n={2} />}
    </Section>
  );
}
