"use client";

import { ChevronDownIcon, CopyIcon, MailIcon, MessageCircleIcon, PhoneIcon, SendIcon, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { mailHref, whatsappHref } from "@shared/contact";

export type Way = "email" | "whatsapp" | "telephone" | "main";
interface Option { key: string; way: Way; label: string; done: string; icon: LucideIcon; href?: string; copy?: boolean }
export interface SendProps {
  to: { email?: string; phone?: string; source: string };
  mailReady: boolean;
  subject: string;
  text: string;
  /** Ce qui part : « Réponse » ou « Visite », pour la confirmation. */
  noun: "Réponse" | "Visite";
  label: string;
  pending: boolean;
  disabled?: boolean;
  onSend: (way: Way, done: string) => void;
}

/** Les façons d'écrire à cette personne, la plus naturelle d'abord. Seul ce qui peut aboutir est proposé. */
function waysFor({ to, mailReady, subject, text, noun, label }: SendProps): Option[] {
  const wa = to.phone ? whatsappHref(to.phone, text) : null;
  const email: Option[] = to.email && mailReady ? [{ key: "email", way: "email", label, done: noun === "Visite" ? "Visite proposée." : "Réponse envoyée.", icon: SendIcon }] : [];
  const whatsapp: Option[] = wa ? [{ key: "whatsapp", way: "whatsapp", label: "Ouvrir WhatsApp", done: `${noun} notée. Il reste à envoyer le message dans WhatsApp.`, icon: MessageCircleIcon, href: wa }] : [];
  const copy: Option[] = [{ key: "copie", way: "main", label: "Copier le message", done: `${noun} notée. Collez le message là où vous l'envoyez.`, icon: CopyIcon, copy: true }];
  const own: Option[] = to.email ? [{ key: "messagerie", way: "main", label: "Ouvrir ma messagerie", done: `${noun} notée. Il reste à envoyer le message depuis votre messagerie.`, icon: MailIcon, href: mailHref(to.email, subject, text) }] : [];
  const phone: Option[] = to.phone ? [{ key: "telephone", way: "telephone", label: "Noter comme dit au téléphone", done: `${noun} notée.`, icon: PhoneIcon }] : [];
  return to.source === "whatsapp" || !to.email ? [...whatsapp, ...email, ...copy, ...own, ...phone] : [...email, ...copy, ...whatsapp, ...own, ...phone];
}

/** Le bouton principal envoie par le moyen le plus naturel ; les autres sont dans le menu voisin. */
export function SendBar(props: SendProps) {
  const { to, text, pending, onSend } = props;
  const [main, ...others] = waysFor(props);
  const off = props.disabled || pending || !text.trim();
  const act = async (o: Option) => {
    if (o.copy) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        toast.error("La copie n'a pas fonctionné. Sélectionnez le texte, puis copiez-le.");
        return;
      }
    }
    onSend(o.way, o.done);
  };
  const link = (o: Option) => ({ href: o.href, onClick: () => void act(o), ...(o.way === "whatsapp" ? { target: "_blank", rel: "noopener noreferrer" } : {}) });
  const hint = main.way === "email" ? `Envoi par e-mail à ${to.email}` : main.way === "whatsapp" ? `Envoi par WhatsApp au ${to.phone}` : to.email ? "L'envoi par e-mail n'est pas encore branché : copiez le message, puis envoyez-le vous-même." : "";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-48 flex-1 text-muted-foreground wrap-anywhere">{hint}</p>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {others.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" disabled={off}>Autre moyen<ChevronDownIcon data-icon="inline-end" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-64">
              <DropdownMenuGroup>
                {others.map((o) => (o.href ? <DropdownMenuItem key={o.key} asChild className="min-h-10"><a {...link(o)}><o.icon />{o.label}</a></DropdownMenuItem> : <DropdownMenuItem key={o.key} className="min-h-10" onSelect={() => void act(o)}><o.icon />{o.label}</DropdownMenuItem>))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {main.href && !off ? (
          <Button asChild><a {...link(main)}><main.icon data-icon="inline-start" />{main.label}</a></Button>
        ) : (
          <Button type="button" disabled={off} onClick={() => void act(main)}>{pending ? <Spinner data-icon="inline-start" /> : <main.icon data-icon="inline-start" />}{main.label}</Button>
        )}
      </div>
    </div>
  );
}
