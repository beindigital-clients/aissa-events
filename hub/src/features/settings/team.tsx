"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { EllipsisIcon, UserPlusIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ActionButton, Choice, Confirm, CopyButton, Initials, Panel, Rows, Section } from "@/components/kit";
import { useAddress } from "@/features/events/address";
import { useSave } from "@/lib/save";
import { dayInParis, longDay } from "@shared/dates";

type Role = "admin" | "equipe";
const ROLE: Record<Role, { label: string; text: string }> = {
  equipe: { label: "Équipe", text: "Prépare les devis, les événements, les commandes et le site. Ne voit ni les finances ni les marges, et ne touche ni aux réglages ni aux accès." },
  admin: { label: "Administration", text: "Peut tout faire, y compris modifier les réglages et ouvrir des accès." },
};

export function Team() {
  const at = useAddress();
  const me = useQuery(api.auth.me, {});
  const team = useQuery(api.auth.team, {});
  const access = useSave(api.auth.setAccess);
  const cancel = useSave(api.auth.cancelInvite);
  const link = useSave(api.auth.memberLink);
  const [cutting, setCutting] = useState<{ id: Id<"users">; name: string } | null>(null);
  const [given, setGiven] = useState<{ url: string; name: string } | null>(null);
  return (
    <>
      <Section title="Accès de l'équipe" description="Chaque personne a son propre mot de passe." action={<Button onClick={() => at.push({ nouveau: "1" })}><UserPlusIcon data-icon="inline-start" />Inviter</Button>} flush>
        {team && me ? (
          <ul className="divide-y border-t">
            {team.users.map((u) => (
              <li key={u._id} className="flex items-center gap-4 px-5 py-3">
                <Initials name={u.name} />
                <div className="min-w-0 flex-1"><p className="font-medium">{u.name}{u._id === me._id ? <span className="font-normal text-muted-foreground"> (vous)</span> : null}</p><p className="truncate text-muted-foreground">{u.email}</p></div>
                <Badge variant={u.disabled ? "danger" : "neutral"}>{u.disabled ? "Accès coupé" : ROLE[u.role].label}</Badge>
                {u._id === me._id ? null : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions pour ${u.name}`} disabled={access.pending || link.pending}><EllipsisIcon /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                      <DropdownMenuGroup>
                        {u.disabled ? <DropdownMenuItem onSelect={() => void access.run({ userId: u._id, disabled: false }, `${u.name} a de nouveau accès au hub.`)}>Redonner l&apos;accès</DropdownMenuItem> : (
                          <>
                            <DropdownMenuItem onSelect={() => void access.run({ userId: u._id, role: u.role === "admin" ? "equipe" : "admin" }, u.role === "admin" ? `${u.name} fait maintenant partie de l'équipe.` : `${u.name} administre maintenant le hub.`)}>{u.role === "admin" ? "Passer en « Équipe »" : "Passer en « Administration »"}</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void link.run({ userId: u._id }).then((r) => r && setGiven({ url: r.url, name: u.name }))}>Lien pour un nouveau mot de passe</DropdownMenuItem>
                            <DropdownMenuItem variant="destructive" onSelect={() => setCutting({ id: u._id, name: u.name })}>Couper l&apos;accès</DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
            {team.invitations.map((i) => (
              <li key={i._id} className="flex items-center gap-4 px-5 py-3">
                <Initials name={i.name || i.email} />
                <div className="min-w-0 flex-1"><p className="font-medium">{i.name}</p><p className="text-muted-foreground [overflow-wrap:anywhere]">{i.email}, lien valable jusqu&apos;au {longDay(dayInParis(i.expiresAt), false)}</p></div>
                <Badge variant="info" className="max-sm:hidden">Invitation</Badge>
                <ActionButton variant="ghost" disabled={cancel.pending} aria-label={`Annuler l'invitation de ${i.name}`} onClick={() => void cancel.run({ id: i._id }, "Invitation annulée. Le lien ne fonctionne plus.")}>Annuler</ActionButton>
              </li>
            ))}
          </ul>
        ) : <Rows n={2} />}
      </Section>
      {at.get("nouveau") === "1" ? <Invite onClose={() => at.replace({ nouveau: null })} /> : null}
      <Panel open={given !== null} onClose={() => setGiven(null)} title="Nouveau mot de passe" description={given ? `Transmettez ce lien à ${given.name}. Il fonctionne une heure, une seule fois.` : undefined}>{given ? <GivenLink url={given.url} /> : null}</Panel>
      <Confirm open={cutting !== null} onOpenChange={(o) => !o && setCutting(null)} title={`Couper l'accès de ${cutting?.name ?? ""} ?`} text="La personne est déconnectée tout de suite de tous ses appareils. Vous pourrez lui redonner l'accès." confirm="Couper l'accès" danger onConfirm={() => void access.run({ userId: cutting!.id, disabled: true }, `L'accès de ${cutting!.name} est coupé.`)} />
    </>
  );
}

function GivenLink({ url }: { url: string }) {
  return (
    <div className="flex flex-col gap-3">
      <Input readOnly aria-label="Lien personnel" value={url} onFocus={(e) => e.target.select()} />
      <CopyButton variant="default" text={url} label="Copier le lien" done="Lien copié." className="w-fit" />
    </div>
  );
}

function Invite({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("equipe");
  const [tried, setTried] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const ready = useQuery(api.settings.connections, {})?.mail.ready;
  const invite = useSave(api.auth.invite);
  const noName = tried && !name.trim();
  const noMail = tried && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const submit = async () => {
    setTried(true);
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return;
    const r = await invite.run({ name, email, role });
    if (r) setUrl(r.url);
  };
  if (url)
    return (
      <Panel open onClose={onClose} title="Invitation prête" footer={<Button variant="outline" onClick={onClose}>Fermer</Button>}>
        <Alert role="status" variant="success">
          <AlertTitle>{ready ? `Un message part à ${email.trim()}` : `Transmettez ce lien à ${name.trim()}`}</AlertTitle>
          <AlertDescription>{ready ? "S'il n'arrive pas, vous pouvez aussi donner ce lien vous-même." : "La messagerie n'est pas branchée : copiez le lien et envoyez-le par SMS ou WhatsApp."} Il fonctionne sept jours, une seule fois. Il ne sera plus affiché ensuite.</AlertDescription>
        </Alert>
        <GivenLink url={url} />
      </Panel>
    );
  return (
    <Panel open onClose={onClose} title="Inviter une personne" footer={<><Button variant="outline" onClick={onClose}>Revenir</Button><ActionButton type="submit" form="inviter" pending={invite.pending}>Créer l&apos;invitation</ActionButton></>}>
      <form id="inviter" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <FieldGroup>
          <Field data-invalid={noName || undefined}><FieldLabel htmlFor="inv-nom">Son nom</FieldLabel><Input id="inv-nom" autoFocus autoComplete="off" value={name} maxLength={80} aria-invalid={noName || undefined} onChange={(e) => setName(e.target.value)} />{noName ? <FieldError>Indiquez le nom de la personne.</FieldError> : null}</Field>
          <Field data-invalid={noMail || undefined}><FieldLabel htmlFor="inv-mail">Son adresse e-mail</FieldLabel><Input id="inv-mail" type="email" autoComplete="off" value={email} aria-invalid={noMail || undefined} onChange={(e) => setEmail(e.target.value)} />{noMail ? <FieldError>Cette adresse e-mail n&apos;est pas valide.</FieldError> : null}</Field>
          <Field>
            <FieldLabel asChild><span>Ce qu&apos;elle peut faire</span></FieldLabel>
            <Choice label="Ce que la personne peut faire" value={role} onChange={setRole} options={(["equipe", "admin"] as const).map((r) => ({ value: r, label: ROLE[r].label }))} />
            <FieldDescription>{ROLE[role].text}</FieldDescription>
          </Field>
        </FieldGroup>
      </form>
    </Panel>
  );
}
