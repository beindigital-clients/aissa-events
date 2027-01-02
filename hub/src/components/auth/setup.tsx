"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
// eslint-disable-next-line no-restricted-imports
import { useMutation, useQuery } from "convex/react";
import { TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton } from "@/components/kit";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deviceName, setSession } from "@/lib/auth-store";
import { errorText } from "@/lib/save";
import { AuthTitle, PasswordInput, useLeaveWhenSignedIn } from "./frame";

/** Premier jour : crée le compte qui gère le hub. */
export function Setup() {
  useLeaveWhenSignedIn();
  const router = useRouter();
  const status = useQuery(api.auth.status, {});
  const setup = useMutation(api.auth.setup);
  const [f, setF] = useState({ name: "", email: "", password: "", code: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (status && !status.needsSetup) router.replace("/connexion");
  }, [status, router]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await setup({ name: f.name, email: f.email, password: f.password, code: f.code || undefined, device: deviceName() });
      if (res.ok) setSession(res.session);
      else setError(res.error);
    } catch (err) {
      setError(errorText(err));
    }
    setPending(false);
  };
  return (
    <>
      <AuthTitle title="Bienvenue dans votre hub" text="Créez votre accès. Vous pourrez ensuite inviter d'autres personnes." />
      <form onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          {error ? <Alert variant="danger"><TriangleAlertIcon /><AlertDescription>{error}</AlertDescription></Alert> : null}
          <Field>
            <FieldLabel htmlFor="name">Votre prénom et votre nom</FieldLabel>
            <Input id="name" autoComplete="name" required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">Adresse e-mail</FieldLabel>
            <Input id="email" type="email" autoComplete="username" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Mot de passe</FieldLabel>
            <PasswordInput id="password" isNew value={f.password} onChange={(password) => setF({ ...f, password })} />
            <FieldDescription>Une phrase courte convient très bien, par exemple quatre mots à la suite.</FieldDescription>
          </Field>
          {status?.codeNeeded ? (
            <Field>
              <FieldLabel htmlFor="code">Code d&apos;installation</FieldLabel>
              <Input id="code" required autoComplete="off" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
              <FieldDescription>Il vous a été remis avec l&apos;application.</FieldDescription>
            </Field>
          ) : null}
          <ActionButton type="submit" size="lg" pending={pending}>Créer mon accès</ActionButton>
        </FieldGroup>
      </form>
    </>
  );
}
