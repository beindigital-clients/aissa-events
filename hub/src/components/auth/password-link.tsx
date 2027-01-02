"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
// eslint-disable-next-line no-restricted-imports
import { useMutation, useQuery } from "convex/react";
import { TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton } from "@/components/kit";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { deviceName, setSession } from "@/lib/auth-store";
import { errorText } from "@/lib/save";
import { AuthTitle, PasswordInput } from "./frame";

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** Lien reçu par e-mail : invitation ou nouveau mot de passe. Le secret est après « # », il ne part donc jamais dans les journaux du serveur. */
export function PasswordLink() {
  const router = useRouter();
  const secret = useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => null);
  const link = useQuery(api.auth.readLink, secret ? { secret } : "skip");
  // oxlint-disable-next-line rules-of-hooks
  const accept = useMutation(api.auth.useLink);
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  if (secret === null || (secret && link === undefined) || done) return <Skeleton className="h-64 w-full" />;
  if (!link)
    return (
      <>
        <AuthTitle title="Ce lien ne fonctionne plus" text="Il a déjà servi, ou il est trop ancien. Demandez-en un nouveau depuis l'écran de connexion." />
        <Button asChild size="lg"><Link href="/connexion">Aller à la connexion</Link></Button>
      </>
    );
  const invited = link.kind === "invitation";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await accept({ secret: secret ?? "", password, name: invited ? (name ?? link.name) : undefined, device: deviceName() });
      if (res.ok) {
        setDone(true);
        setSession(res.session);
        router.replace("/");
        return;
      }
      setError(res.error);
    } catch (err) {
      setError(errorText(err));
    }
    setPending(false);
  };
  return (
    <>
      <AuthTitle title={invited ? "Créez votre accès" : "Nouveau mot de passe"} text={link.email} />
      <form onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          {error ? <Alert variant="danger"><TriangleAlertIcon /><AlertDescription>{error}</AlertDescription></Alert> : null}
          {invited ? (
            <Field>
              <FieldLabel htmlFor="name">Votre prénom et votre nom</FieldLabel>
              <Input id="name" autoComplete="name" required value={name ?? link.name} onChange={(e) => setName(e.target.value)} />
            </Field>
          ) : null}
          <input type="email" autoComplete="username" value={link.email} readOnly hidden />
          <Field>
            <FieldLabel htmlFor="password">Mot de passe</FieldLabel>
            <PasswordInput id="password" isNew value={password} onChange={setPassword} />
            <FieldDescription>Une phrase courte convient très bien, par exemple quatre mots à la suite.</FieldDescription>
          </Field>
          <ActionButton type="submit" size="lg" pending={pending}>{invited ? "Créer mon accès" : "Enregistrer le mot de passe"}</ActionButton>
        </FieldGroup>
      </form>
    </>
  );
}
