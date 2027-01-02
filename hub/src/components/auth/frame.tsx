"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { useSession } from "@/lib/auth-client";

/** Cadre des écrans d'accès : la marque à gauche, une seule chose à faire à droite. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <header className="flex items-center justify-center bg-sidebar px-8 py-8 lg:items-start lg:justify-start lg:p-12">
        <Image src="/logo.svg" alt="Aïssa Events" width={1162} height={356} priority className="h-12 w-auto brightness-0 invert sepia-[.35] saturate-[1.6] lg:h-16" />
      </header>
      <main className="flex items-start justify-center px-5 py-10 sm:px-10 lg:items-center">
        <div className="flex w-full max-w-md flex-col gap-8">{children}</div>
      </main>
    </div>
  );
}
export const AuthTitle = ({ title, text }: { title: string; text?: string }) => (
  <div className="flex flex-col gap-2">
    <h1 className="font-serif text-3xl font-normal tracking-tight text-balance">{title}</h1>
    {text ? <p className="text-muted-foreground">{text}</p> : null}
  </div>
);

/** Adresse interne demandée avant la connexion. Une adresse d'un autre site est ignorée. */
export const safeNext = (s: string | null): string => (s && /^\/(?![/\\])/.test(s) ? s : "/");

/** Une personne déjà connectée n'a rien à faire ici. */
export function useLeaveWhenSignedIn(): void {
  const { session, ready } = useSession();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("suite"));
  useEffect(() => {
    if (ready && session) router.replace(next);
  }, [ready, session, router, next]);
}

export function PasswordInput({ id, value, onChange, isNew, invalid }: { id: string; value: string; onChange: (v: string) => void; isNew?: boolean; invalid?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <InputGroup>
      <InputGroupInput id={id} type={shown ? "text" : "password"} autoComplete={isNew ? "new-password" : "current-password"} required value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton size="icon-sm" aria-label={shown ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOffIcon /> : <EyeIcon />}</InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
