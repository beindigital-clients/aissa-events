"use client";

/** Pièces communes au catalogue, aux prestataires, aux achats et au matériel. */
import { useCallback, useId, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileTextIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { FileView } from "@convex/files";
import { ActionButton, Confirm, FileButton, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { useSave } from "@/lib/save";
import { useUpload } from "@/lib/upload";
import { cn } from "@/lib/utils";

/** Le nom d'une ligne : tout le rang est cliquable, un seul arrêt au clavier. Le rang porte `relative`. */
export const rowLink = "rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset";
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n > 1 ? many : one}`;

/** Filtres et fiche ouverte, portés par l'adresse. */
export function useAddress() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const set = useCallback(
    (changes: Record<string, string | null>, how: "push" | "replace" = "push") => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v);
        else next.delete(k);
      const q = next.toString();
      router[how](q ? `${path}?${q}` : path, { scroll: false });
    },
    [params, router, path],
  );
  return { get: (k: string) => params.get(k), set };
}

/** Garde la dernière valeur pendant que le panneau se ferme. */
export function useKept<T>(value: T | null | undefined): T | null {
  const [kept, setKept] = useState<T | null>(value ?? null);
  if (value !== null && value !== undefined && value !== kept) setKept(value);
  return value ?? kept;
}
/** Change à chaque ouverture : sert de `key` pour repartir d'un formulaire neuf. */
export function useOpenings(open: boolean): number {
  const [state, set] = useState({ open, n: 0 });
  if (state.open !== open) set({ open, n: state.n + Number(open) });
  return state.n;
}

/** Formulaire dans un panneau. Une fermeture après une saisie demande confirmation. */
export function FormPanel({ open, onClose, onSubmit, title, description, submit, pending, children, wide, aside }: { open: boolean; onClose: () => void; onSubmit: () => void; title: string; description?: ReactNode; submit: string; pending?: boolean; children: ReactNode; wide?: boolean; aside?: ReactNode }) {
  const id = useId();
  const [touched, setTouched] = useState(false);
  const [asking, setAsking] = useState(false);
  const leave = () => (touched ? setAsking(true) : onClose());
  return (
    <>
      <Panel open={open} onClose={leave} title={title} description={description} wide={wide} footer={<>{aside}<Button type="button" variant="outline" onClick={leave}>Revenir</Button><ActionButton type="submit" form={id} pending={pending}>{submit}</ActionButton></>}>
        <form
          id={id}
          noValidate
          onChange={() => setTouched(true)}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (!pending) onSubmit();
          }}
          className="flex flex-col gap-6"
        >
          {children}
        </form>
      </Panel>
      <Confirm open={asking} onOpenChange={setAsking} title="Quitter sans enregistrer ?" text="Ce que vous venez de saisir sera perdu." confirm="Quitter" danger onConfirm={onClose} />
    </>
  );
}

const tone = (pct: number) => (pct >= 40 ? ["text-tone-green", "bg-tone-green"] : pct >= 20 ? ["text-tone-amber", "bg-tone-amber"] : ["text-tone-copper", "bg-tone-copper"]);
export const marginText = (pct: number) => tone(pct)[0];
/** Part de marge : une jauge et son pourcentage. */
export function Margin({ pct, className }: { pct: number; className?: string }) {
  const [text, fill] = tone(pct);
  return (
    <span className={cn("flex items-center justify-end gap-2.5", className)}>
      <span aria-hidden className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary"><span className={cn("block h-full rounded-full", fill)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></span>
      <span className={cn("tnum min-w-11 text-right font-medium whitespace-nowrap", text)}>{pct < 0 ? `−\u202f${-pct}` : pct}&nbsp;%</span>
    </span>
  );
}

/** Dépose un fichier et rend de quoi l'enregistrer. En cas d'échec, l'erreur s'affiche et le résultat est `null`. */
export function useFile() {
  const url = useSave(api.files.uploadUrl);
  const [pending, setPending] = useState(false);
  const { run } = url;
  const send = useUpload(useCallback(async () => {
    const u = await run({});
    if (!u) throw new Error("Le fichier n'est pas parti. Réessayez.");
    return u;
  }, [run]));
  const upload = async (file: File): Promise<{ storageId: Id<"_storage">; name: string } | null> => {
    setPending(true);
    try {
      return { storageId: await send(file), name: file.name };
    } catch (e) {
      toast.error(e instanceof TypeError || !(e instanceof Error) ? "Le fichier n'est pas parti. Vérifiez votre connexion internet, puis réessayez." : e.message, { duration: 9000 });
      return null;
    } finally {
      setPending(false);
    }
  };
  return { upload, pending };
}
export function FileField({ label, file, current, onFile }: { label: string; file: File | null; current?: FileView | null; onFile: (f: File) => void }) {
  const name = file?.name ?? current?.name;
  return (
    <Field>
      <FieldLabel asChild><span>{label}</span></FieldLabel>
      <div className="flex flex-wrap items-center gap-3">
        <FileButton onFile={onFile}>{name ? "Remplacer le fichier" : "Choisir un fichier"}</FileButton>
        <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{name ?? "PDF ou photo, 10 Mo au plus"}</span>
      </div>
    </Field>
  );
}
export const FileLink = ({ file, children }: { file: FileView; children?: ReactNode }) =>
  file.url ? (
    <a href={file.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
      <FileTextIcon aria-hidden className="size-4 shrink-0" />
      {children ?? "Ouvrir le fichier"}
    </a>
  ) : <span className="text-muted-foreground">Fichier indisponible</span>;
