"use client";

/**
 * Pièces communes de l'application, bâties sur shadcn (`components/ui`). Un écran se compose d'abord avec elles : même en-tête, mêmes
 * pastilles, mêmes montants partout.
 */
import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import { CheckIcon, CopyIcon, SearchIcon, UploadIcon, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { centsToInput, formatCents, formatQty, parseEuros, parseQty } from "@shared/money";
import type { Label } from "@shared/labels";

// ------------------------------------------------------------------------------------------------ page

/** En-tête d'écran : un seul titre, une phrase utile, et au plus une action principale. */
export function PageHeader({ title, description, badge, actions }: { title: ReactNode; description?: ReactNode; badge?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-3xl leading-tight font-normal tracking-tight text-balance">{title}</h1>
          {badge}
        </div>
        {description ? <p className="max-w-prose text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Corps d'écran : largeur, marges et espacement vertical identiques partout. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8", className)}>{children}</div>;
}

/** Un bloc titré sur fond blanc. `flush` : le contenu (tableau, liste) touche les bords. */
export function Section({ title, description, action, children, flush, className }: { title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={cn("overflow-hidden rounded-xl bg-card ring-1 ring-border", className)}>
      {title ? (
        <div className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4", flush ? "pb-3" : "pb-0")}>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={id} className="text-base font-semibold">{title}</h2>
            {description ? <p className="text-muted-foreground">{description}</p> : null}
          </div>
          {action ? <div className="flex flex-wrap items-center gap-2 has-[>[data-variant=ghost]:only-child]:-mr-3">{action}</div> : null}
        </div>
      ) : null}
      <div className={flush ? undefined : "p-5"}>{children}</div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------ affichage

export const StatusBadge = ({ label, tone, className }: Label & { className?: string }) => <Badge variant={tone} className={className}>{label}</Badge>;
/** Un montant : chiffres alignés, jamais coupé en fin de ligne. */
export const Money = ({ cents, sign, className }: { cents: number; sign?: boolean; className?: string }) => <span className={cn("tnum whitespace-nowrap", className)}>{formatCents(cents, { sign })}</span>;

export interface StatItem {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  href?: string;
  tone?: "default" | "success" | "danger";
}
/** Chiffres clés, sur une rangée continue séparée par des filets. */
export function Stats({ items }: { items: StatItem[] }) {
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-xl bg-border ring-1 ring-border *:min-w-0 *:flex-[1_1_9.5rem]">
      {items.map((s) => {
        const body = (
          <>
            <dt className="text-muted-foreground">{s.href ? <Link href={s.href} className="outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">{s.label}</Link> : s.label}</dt>
            <dd className={cn("tnum text-2xl font-semibold tracking-tight", s.tone === "success" && "text-tone-green", s.tone === "danger" && "text-tone-copper")}>{s.value}</dd>
            {s.note ? <dd className="text-xs text-muted-foreground">{s.note}</dd> : null}
          </>
        );
        // le lien vit dans l'intitulé et s'étend à toute la case : une liste de définitions n'accepte que des `div`
        return (
          <div key={s.label} className={cn("relative flex flex-col gap-1 bg-card px-5 py-4", s.href && "transition-colors has-[a:hover]:bg-muted")}>{body}</div>
        );
      })}
    </dl>
  );
}

/** Une liste « intitulé : valeur ». Les valeurs vides ne s'affichent pas. */
export function Facts({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("flex flex-col divide-y", className)}>
      {items.filter((i) => i.value !== undefined && i.value !== null && i.value !== "").map((i) => (
        <div key={i.label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2.5 first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{i.label}</dt>
          <dd className="text-right font-medium">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const initials = (name: string): string => name.split(/[\s-]+/).filter((w) => /^\p{L}/u.test(w) && !/^(et|de|du|la|le)$/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
export const Initials = ({ name, className }: { name: string; className?: string }) => (
  <Avatar className={cn("size-9", className)} aria-hidden>
    <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">{initials(name)}</AvatarFallback>
  </Avatar>
);

/** Rien à afficher : dit pourquoi, et propose la suite. */
export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon"><Icon /></EmptyMedia>
        <EmptyTitle as="h2">{title}</EmptyTitle>
        {text ? <EmptyDescription>{text}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

/** Attente d'une liste ou d'un tableau. */
export const Rows = ({ n = 5, className }: { n?: number; className?: string }) => (
  <div role="status" aria-label="Chargement" className={cn("flex flex-col gap-3 p-5", className)}>
    {Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
  </div>
);

// ------------------------------------------------------------------------------------------------ saisie

/** Recherche dans une liste. Le filtre ignore accents et majuscules : voir `matches`. */
export function SearchField({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <InputGroup className={cn("w-full bg-card sm:w-72", className)}>
      <InputGroupAddon><SearchIcon /></InputGroupAddon>
      <InputGroupInput type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </InputGroup>
  );
}
export const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const matches = (term: string, ...fields: (string | undefined | null)[]): boolean => {
  const hay = plain(fields.filter(Boolean).join(" "));
  return plain(term).split(/\s+/).every((w) => hay.includes(w));
};

/** Choix entre 2 et 7 vues ou filtres. Une option reste toujours active. */
export function Choice<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string; className?: string }) {
  return (
    <ToggleGroup type="single" variant="outline" spacing={0} value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className={cn("max-w-full flex-wrap bg-card *:grow", className)}>
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className="px-3.5! data-[state=on]:bg-accent data-[state=on]:text-accent-foreground">
          {o.label}
          {o.count ? <span className="tnum text-muted-foreground">{o.count}</span> : null}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Liste déroulante simple. Pour 2 à 5 options courtes, préférez `Choice`. */
export function Pick<T extends string>({ value, onChange, options, placeholder = "Choisir", id, invalid, disabled, className, label }: { value: T | undefined; onChange: (v: T) => void; options: readonly (T | { value: T; label: string })[]; placeholder?: string; id?: string; invalid?: boolean; disabled?: boolean; className?: string; label?: string }) {
  return (
    <Select value={value ?? ""} onValueChange={(v) => v && onChange(v as T)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label} aria-invalid={invalid || undefined} className={cn("w-full", className)}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>
          {options.map((o) => {
            const opt = typeof o === "string" ? { value: o, label: o } : o;
            return <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>;
          })}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

type TextInput = Omit<ComponentProps<typeof InputGroupInput>, "value" | "onChange" | "type">;

/** Un nombre tapé comme on l'écrit en français. Ce qui n'est pas un nombre est signalé, pas corrigé en silence. */
function NumberField({ value, onValue, parse, show, unit, className, ...props }: TextInput & { value: number | undefined; onValue: (v: number | undefined) => void; parse: (s: string) => number | null; show: (n: number) => string; unit?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft !== null && draft.trim() !== "" && parse(draft) === null;
  return (
    <InputGroup className={className}>
      <InputGroupInput
        inputMode="decimal"
        autoComplete="off"
        {...props}
        aria-invalid={bad || props["aria-invalid"]}
        value={draft ?? (value === undefined ? "" : show(value))}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = e.target.value.trim() === "" ? undefined : parse(e.target.value);
          if (n !== null) onValue(n);
        }}
        onBlur={(e) => {
          if (!bad) setDraft(null);
          props.onBlur?.(e);
        }}
      />
      {unit ? <InputGroupAddon align="inline-end"><InputGroupText>{unit}</InputGroupText></InputGroupAddon> : null}
    </InputGroup>
  );
}
export const MoneyInput = ({ cents, onCents, ...props }: TextInput & { cents: number | undefined; onCents: (v: number | undefined) => void }) => <NumberField {...props} value={cents} onValue={onCents} parse={parseEuros} show={centsToInput} unit="€" />;
export const QtyInput = ({ qty, onQty, unit, ...props }: TextInput & { qty: number | undefined; onQty: (v: number | undefined) => void; unit?: string }) => <NumberField {...props} value={qty} onValue={onQty} parse={parseQty} show={formatQty} unit={unit} />;
/** Jour « AAAA-MM-JJ », avec le calendrier du système. */
export const DayInput = ({ day, onDay, ...props }: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & { day: string | undefined; onDay: (v: string) => void }) => <Input {...props} type="date" value={day ?? ""} onChange={(e) => onDay(e.target.value)} />;
export const TimeInput = ({ time, onTime, ...props }: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & { time: string | undefined; onTime: (v: string) => void }) => <Input {...props} type="time" value={time ?? ""} onChange={(e) => onTime(e.target.value)} />;

/** Bouton qui attend : il se désactive et le montre. */
export function ActionButton({ pending, icon: Icon, children, disabled, ...props }: ComponentProps<typeof Button> & { pending?: boolean; icon?: LucideIcon }) {
  return (
    <Button type="button" {...props} disabled={disabled || pending}>
      {pending ? <Spinner data-icon="inline-start" /> : Icon ? <Icon data-icon="inline-start" /> : null}
      {children}
    </Button>
  );
}

export function CopyButton({ text, label = "Copier", done = "Copié.", ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { text: string; label?: string; done?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      {...props}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => {
            setOk(true);
            toast.success(done);
            setTimeout(() => setOk(false), 2000);
          },
          () => toast.error("La copie n'a pas fonctionné."),
        )
      }
    >
      {ok ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {label}
    </Button>
  );
}

/** Choix d'un fichier, présenté comme un bouton normal. */
export function FileButton({ onFile, accept = "image/*,application/pdf", children = "Ajouter un fichier", pending, capture, ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { onFile: (f: File) => void; accept?: string; pending?: boolean; capture?: "environment"; icon?: LucideIcon }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        capture={capture}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      <ActionButton variant="outline" icon={UploadIcon} pending={pending} {...props} onClick={() => ref.current?.click()}>{children}</ActionButton>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ panneaux

/** Cliquer « Annuler » dans le message du bas ne ferme pas le panneau ouvert. */
const keepForToast = (e: Event) => (e.target as Element | null)?.closest?.("[data-sonner-toaster]") && e.preventDefault();

/** À l'ouverture, le premier champ du formulaire attend la saisie. Sans formulaire, ou au doigt (le clavier cacherait l'écran), le panneau lui-même. */
const focusFirst = (e: Event) => {
  const box = e.currentTarget as HTMLElement | null;
  if (!box) return;
  e.preventDefault();
  const field = window.matchMedia("(pointer: coarse)").matches ? null : box.querySelector<HTMLElement>("form input:not([type=file], [type=hidden], [type=search], [tabindex='-1'], :disabled), form textarea:not(:disabled)");
  (field ?? box).focus({ preventScroll: true });
};

/** Panneau latéral : détail ou formulaire, sans quitter la page. `footer` porte l'action principale, à droite. */
export function Panel({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className={wide ? "data-[side=right]:sm:max-w-3xl" : undefined} onOpenAutoFocus={focusFirst} onInteractOutside={keepForToast} {...(description ? {} : { "aria-describedby": undefined })}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-6 py-5 *:shrink-0">{children}</div>
        {footer ? <SheetFooter>{footer}</SheetFooter> : null}
      </SheetContent>
    </Sheet>
  );
}

/** Demande confirmation avant un geste qui engage (annuler un événement, mettre le site en ligne). Un geste annulable n'en a pas besoin. */
export function Confirm({ open, onOpenChange, title, text, confirm, danger, onConfirm, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; text: ReactNode; confirm: string; danger?: boolean; onConfirm: () => void; children?: ReactNode }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>Revenir</AlertDialogCancel>
          <AlertDialogAction variant={danger ? "destructive" : "default"} onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
