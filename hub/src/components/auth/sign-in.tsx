"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
// eslint-disable-next-line no-restricted-imports
import { useMutation, useQuery } from "convex/react";
import { MailCheckIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { ActionButton } from "@/components/kit";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deviceName, setSession } from "@/lib/auth-store";
import { errorText } from "@/lib/save";
import { AuthTitle, PasswordInput, useLeaveWhenSignedIn } from "./frame";

export function SignIn() {
  useLeaveWhenSignedIn();
  const router = useRouter();
  const status = useQuery(api.auth.status, {});
  const signIn = useMutation(api.auth.signIn);
  const askReset = useMutation(api.auth.requestReset);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (status?.needsSetup) router.replace("/installation");
  }, [status, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (forgot) {
        await askReset({ email });
        setSent(true);
      } else {
        const res = await signIn({ email, password, device: deviceName() });
        if (res.ok) setSession(res.session);
        else setError(res.error);
      }
    } catch (err) {
      setError(errorText(err));
    }
    setPending(false);
  };
  const back = () => {
    setForgot(false);
    setSent(false);
    setError(null);
  };

  if (sent)
    return (
      <>
        <AuthTitle title="Regardez vos e-mails" />
        <Alert variant="success"><MailCheckIcon /><AlertDescription>Si un accès existe pour {email}, un lien vient de partir. Il fonctionne pendant une heure.</AlertDescription></Alert>
        <Button variant="outline" onClick={back}>Revenir à la connexion</Button>
      </>
    );
  return (
    <>
      <AuthTitle title={forgot ? "Mot de passe oublié" : "Connexion"} text={forgot ? "Indiquez votre adresse e-mail. Vous recevrez un lien pour choisir un nouveau mot de passe." : undefined} />
      <form onSubmit={(e) => void submit(e)}>
        <FieldGroup>
          {error ? <Alert variant="danger"><TriangleAlertIcon /><AlertDescription>{error}</AlertDescription></Alert> : null}
          {forgot && status && !status.emailReady ? <Alert variant="warning"><TriangleAlertIcon /><AlertDescription>L&apos;envoi d&apos;e-mails n&apos;est pas encore réglé. Demandez un nouveau lien à la personne qui gère le hub.</AlertDescription></Alert> : null}
          <Field>
            <FieldLabel htmlFor="email">Adresse e-mail</FieldLabel>
            <Input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {forgot ? null : (
            <Field>
              <FieldLabel htmlFor="password">Mot de passe</FieldLabel>
              <PasswordInput id="password" value={password} onChange={setPassword} />
            </Field>
          )}
          <ActionButton type="submit" size="lg" pending={pending}>{forgot ? "Recevoir le lien" : "Se connecter"}</ActionButton>
          <Button type="button" variant="link" className="self-start px-0" onClick={() => (forgot ? back() : setForgot(true))}>{forgot ? "Revenir à la connexion" : "Mot de passe oublié"}</Button>
        </FieldGroup>
      </form>
    </>
  );
}
